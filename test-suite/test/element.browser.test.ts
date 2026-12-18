// M19 gate 1: <akemisub-overlay> over a real video, in its wrapping form and with `for`.
import {
  endParkedWorkers,
  type RasterWorkerHandle,
  VideoHost,
  type WorkerLike,
} from '@akemisub/core';
import { type AkemiSubOverlay, defineAkemiSubOverlay } from '@akemisub/element';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { server, userEvent } from 'vitest/browser';
import { primeCanvases } from '../src/browser-engine.ts';
import {
  canLoadTestVideo,
  cleanup,
  HEADER,
  lato,
  lit,
  loadSource,
  makeContainer,
  SYNC_SCRIPT,
  seekTo,
  settle as settleEngine,
  tracker,
} from '../src/video-fixture.ts';

// The tests that play the video are skipped in WebKit when it never loads there. Other browsers fail.
beforeEach(endParkedWorkers);

beforeEach(async (context) => {
  workers = { made: 0, live: 0 };
  if (server.browser === 'webkit' && !(await canLoadTestVideo())) context.skip();
});

const urls: string[] = [];
const overlays: AkemiSubOverlay[] = [];

afterEach(async () => {
  for (const overlay of overlays.splice(0)) overlay.remove();
  for (const url of urls.splice(0)) URL.revokeObjectURL(url);
  await cleanup();
});

defineAkemiSubOverlay();

const RASTER_WORKER_URL = new URL(
  '../../packages/core/dist/worker/raster-worker.js',
  import.meta.url,
).href;

const VTT = 'WEBVTT\n\n00:01.000 --> 00:02.000\nHello there\n';

function blobUrl(text: string): string {
  const url = URL.createObjectURL(new Blob([text]));
  urls.push(url);
  return url;
}

function whenReady(overlay: AkemiSubOverlay): Promise<void> {
  return new Promise((resolve) => {
    overlay.addEventListener('akemisub-ready', () => resolve(), { once: true });
  });
}

function whenError(overlay: AkemiSubOverlay): Promise<{ code: string }> {
  return new Promise((resolve) => {
    overlay.addEventListener(
      'akemisub-error',
      (event) => resolve((event as CustomEvent).detail.error),
      { once: true },
    );
  });
}

// one per test, so a worker that stops after its test does not change the next count
let workers = { made: 0, live: 0 };

function createWorker(): WorkerLike {
  const worker = tracker.create();
  const owner = workers;
  owner.made++;
  owner.live++;
  const terminate = worker.terminate.bind(worker);
  let stopped = false;
  worker.terminate = () => {
    if (!stopped) owner.live--;
    stopped = true;
    terminate();
  };
  return worker;
}

async function configure(overlay: AkemiSubOverlay): Promise<void> {
  overlay.options = { createWorker, backend: 'canvas2d' };
  overlay.fonts = [{ name: 'Lato', data: await lato() }];
  overlay.defaultFamily = 'Lato';
}

function makeVideo(style: string): HTMLVideoElement {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.style.cssText = style;
  return video;
}

/** An overlay that wraps its video, in a 320x180 box. */
async function wrapping(setup?: (overlay: AkemiSubOverlay) => void) {
  const container = makeContainer(320, 180);
  const overlay = document.createElement('akemisub-overlay') as AkemiSubOverlay;
  overlays.push(overlay);
  const video = makeVideo('width:320px;height:180px');
  overlay.append(video);
  await configure(overlay);
  setup?.(overlay);
  const ready = whenReady(overlay);
  container.append(overlay);
  await loadSource(video);
  await ready;
  return { container, overlay, video };
}

const layers = (overlay: AkemiSubOverlay) =>
  (overlay.shadowRoot as ShadowRoot).getElementById('layers') as HTMLElement;
const canvasOf = (overlay: AkemiSubOverlay) =>
  layers(overlay).querySelector('canvas') as HTMLCanvasElement;
const captionsOf = (overlay: AkemiSubOverlay) =>
  layers(overlay).querySelector('[data-akemisub-captions]') as HTMLElement;
const captionText = (overlay: AkemiSubOverlay) =>
  (layers(overlay).querySelector('[data-akemisub-captions]')?.shadowRoot?.textContent ?? '')
    .replace('Xg', '')
    .trim();

// The drawn pixels once the engine has drawn every frame it was asked for. Polling a canvas that a
// worker is still drawing to can stall a read for seconds in Firefox.
async function litAfterSettle(overlay: AkemiSubOverlay): Promise<number> {
  await expect.poll(() => overlay.subtitleEngine, { timeout: 5000 }).not.toBeNull();
  await settleEngine(overlay.subtitleEngine as NonNullable<typeof overlay.subtitleEngine>);
  await primeCanvases([canvasOf(overlay)]);
  return lit(canvasOf(overlay));
}

describe('<akemisub-overlay>', () => {
  it('takes createRasterWorker through options, and the raster workers make the masks', async () => {
    // two waves of 20 events: the first starts the raster pool, the second is made by its workers.
    // The big size keeps the first wave over the area a frame needs to start the pool. The second
    // starts over 1 s after the first frame, out of reach of the events prepared while idle.
    const waves = Array.from({ length: 40 }, (_, i) => {
      const [start, end] = i < 20 ? ['0:00:00.00', '0:00:01.00'] : ['0:00:02.00', '0:00:04.00'];
      const x = 5 + (i % 4) * 78;
      const y = 5 + Math.floor((i % 20) / 4) * 32;
      return `Dialogue: 0,${start},${end},Default,,0,0,0,,{\\an7\\pos(${x},${y})\\fs48}Line ${i} ok\n`;
    }).join('');
    let made = 0;
    const { overlay, video } = await wrapping((el) => {
      el.setAttribute('src', blobUrl(`${HEADER(320, 180)}${waves}`));
      el.setAttribute('type', 'ass');
      el.options = {
        createWorker,
        backend: 'canvas2d',
        rasterWorkers: 2,
        createRasterWorker: () => {
          made++;
          return new Worker(RASTER_WORKER_URL, { type: 'module' }) as unknown as RasterWorkerHandle;
        },
      };
    });
    const engine = overlay.subtitleEngine as NonNullable<typeof overlay.subtitleEngine>;
    await seekTo(video, 0.5);
    await settleEngine(engine);
    await seekTo(video, 2.5);
    await settleEngine(engine);
    expect(made).toBe(2);
    expect(engine.stats().rasterJobs).toBeGreaterThan(0);
  });

  it('shows a live TextTrack given as the track property', async () => {
    let live: TextTrack | undefined;
    const { overlay, video } = await wrapping((el) => {
      live = (el.querySelector('video') as HTMLVideoElement).addTextTrack(
        'subtitles',
        'Live',
        'en',
      );
      live.mode = 'hidden';
      live.addCue(new VTTCue(1, 2, 'From the player'));
      el.track = live;
    });
    await seekTo(video, 1.5);
    await expect.poll(() => captionText(overlay), { timeout: 5000 }).toContain('From the player');
    // a cue added later
    (live as TextTrack).addCue(new VTTCue(3, 4, 'Added later'));
    await seekTo(video, 3.5);
    await expect.poll(() => captionText(overlay), { timeout: 5000 }).toContain('Added later');
    expect((live as TextTrack).mode).toBe('hidden');
    overlay.track = undefined;
    await expect.poll(() => captionText(overlay), { timeout: 5000 }).toBe('');
    expect(video.hasAttribute('data-akemisub-native-hidden')).toBe(false);
  });

  it('moves cues up with the bottom-inset attribute', async () => {
    const { overlay, video } = await wrapping((el) => {
      el.setAttribute('src', blobUrl(VTT));
    });
    await seekTo(video, 1.5);
    const bottom = () => {
      const display = captionsOf(overlay).shadowRoot?.querySelector('[data-part="cue-display"]');
      return (display as HTMLElement).getBoundingClientRect().bottom;
    };
    await expect.poll(captionText.bind(null, overlay), { timeout: 5000 }).toContain('Hello');
    const before = bottom();
    overlay.setAttribute('bottom-inset', '30');
    await expect.poll(() => before - bottom(), { timeout: 5000 }).toBeCloseTo(30, 0);
    expect(overlay.bottomInset).toBe(30);
    overlay.bottomInset = 0;
    await expect.poll(() => before - bottom(), { timeout: 5000 }).toBeCloseTo(0, 0);
  });

  it('draws an ASS track over the video it wraps', async () => {
    const { overlay, video } = await wrapping((el) => {
      el.setAttribute('src', blobUrl(SYNC_SCRIPT));
      el.setAttribute('type', 'ass');
    });
    expect(overlay.subtitleEngine).not.toBeNull();
    expect(canvasOf(overlay)).toBeInstanceOf(HTMLCanvasElement);
    await seekTo(video, 0.75);
    expect(await litAfterSettle(overlay)).toBeGreaterThan(0);
    await seekTo(video, 1.25);
    expect(await litAfterSettle(overlay)).toBe(0);
  });

  it('shows an SRT or WebVTT track as captions', async () => {
    const { overlay, video } = await wrapping((el) => {
      el.setAttribute('src', blobUrl(VTT));
      el.setAttribute('type', 'vtt');
    });
    await seekTo(video, 1.5);
    await expect.poll(() => captionText(overlay), { timeout: 5000 }).toBe('Hello there');
    await seekTo(video, 0.5);
    await expect.poll(() => captionText(overlay), { timeout: 5000 }).toBe('');
  });

  it('covers a video named by `for`, wherever it is', async () => {
    const container = makeContainer(400, 300);
    const video = makeVideo('position:absolute;left:30px;top:20px;width:320px;height:180px');
    video.id = 'movie';
    container.append(video);
    const overlay = document.createElement('akemisub-overlay') as AkemiSubOverlay;
    overlays.push(overlay);
    await configure(overlay);
    overlay.setAttribute('for', 'movie');
    overlay.setAttribute('src', blobUrl(VTT));
    overlay.setAttribute('type', 'vtt');
    const ready = whenReady(overlay);
    container.append(overlay);
    await loadSource(video);
    await ready;
    const v = video.getBoundingClientRect();
    const o = overlay.getBoundingClientRect();
    expect(o.left).toBeCloseTo(v.left, 0);
    expect(o.top).toBeCloseTo(v.top, 0);
    expect(o.width).toBeCloseTo(v.width, 0);
    expect(o.height).toBeCloseTo(v.height, 0);
    expect(getComputedStyle(overlay).pointerEvents).toBe('none');
    await seekTo(video, 1.5);
    await expect.poll(() => captionText(overlay), { timeout: 5000 }).toBe('Hello there');
    // the video moves and changes size: the overlay follows
    video.style.width = '200px';
    video.style.height = '100px';
    await expect.poll(() => overlay.getBoundingClientRect().width).toBeCloseTo(200, 0);
    expect(overlay.getBoundingClientRect().height).toBeCloseTo(100, 0);
  });

  describe.each(['wrapping', 'for'])('letterboxing, %s form', (form) => {
    it('covers the picture, not the whole box', async () => {
      // a 16:9 picture in a 4:3 box: 400x225, 37.5 px from the top
      const container = makeContainer(400, 300);
      const video = makeVideo(
        'position:absolute;inset:0;width:400px;height:300px;object-fit:contain',
      );
      const overlay = document.createElement('akemisub-overlay') as AkemiSubOverlay;
      overlays.push(overlay);
      await configure(overlay);
      overlay.setAttribute('src', blobUrl(VTT));
      overlay.setAttribute('type', 'vtt');
      if (form === 'for') {
        video.id = 'boxed';
        overlay.setAttribute('for', 'boxed');
        container.append(video, overlay);
      } else {
        overlay.append(video);
        overlay.style.cssText = 'position:absolute;inset:0';
        container.append(overlay);
      }
      const ready = whenReady(overlay);
      await loadSource(video);
      await ready;
      await seekTo(video, 1.5);
      await expect.poll(() => captionText(overlay), { timeout: 5000 }).toBe('Hello there');
      const box = video.getBoundingClientRect();
      for (const element of [canvasOf(overlay), captionsOf(overlay)]) {
        const rect = element.getBoundingClientRect();
        expect(rect.left - box.left).toBeCloseTo(0, 0);
        expect(rect.top - box.top).toBeCloseTo(37.5, 0);
        expect(rect.width).toBeCloseTo(400, 0);
        expect(rect.height).toBeCloseTo(225, 0);
      }
    });
  });

  it('use-black-bars lays the captions over the whole box, and toggles without a new engine', async () => {
    const container = makeContainer(400, 300);
    const video = makeVideo(
      'position:absolute;inset:0;width:400px;height:300px;object-fit:contain',
    );
    const overlay = document.createElement('akemisub-overlay') as AkemiSubOverlay;
    overlays.push(overlay);
    overlay.append(video);
    overlay.style.cssText = 'position:absolute;inset:0';
    await configure(overlay);
    overlay.setAttribute('src', blobUrl(VTT));
    overlay.setAttribute('type', 'vtt');
    const ready = whenReady(overlay);
    container.append(overlay);
    await loadSource(video);
    await ready;
    await seekTo(video, 1.5);
    await expect.poll(() => captionText(overlay), { timeout: 5000 }).toBe('Hello there');
    const engine = overlay.subtitleEngine;
    expect(captionsOf(overlay).getBoundingClientRect().height).toBeCloseTo(225, 0);
    overlay.setAttribute('use-black-bars', '');
    await expect
      .poll(() => captionsOf(overlay).getBoundingClientRect().height, { timeout: 5000 })
      .toBeCloseTo(300, 0);
    expect(overlay.useBlackBars).toBe(true);
    overlay.setAttribute('use-black-bars', 'false');
    await expect
      .poll(() => captionsOf(overlay).getBoundingClientRect().height, { timeout: 5000 })
      .toBeCloseTo(225, 0);
    expect(overlay.subtitleEngine).toBe(engine);
  });

  it('is inside the fullscreen element when that contains the overlay', async (context) => {
    const { overlay, video } = await wrapping();
    const host = VideoHost.create({ video, container: layers(overlay) });
    try {
      expect(host.state.presentation).toBe('inline');
      // fullscreen needs a click first
      await userEvent.click(video);
      try {
        await overlay.requestFullscreen();
      } catch (error) {
        // Headless Firefox sometimes loses the click's user activation and denies the request
        if (server.browser === 'firefox') context.skip();
        throw error;
      }
      await expect.poll(() => host.state.presentation).toBe('fullscreen');
      expect(host.state.overlayVisible).toBe(true);
    } finally {
      host.destroy();
      if (document.fullscreenElement) await document.exitFullscreen();
    }
  });

  it('waits for a `for` video that comes later', async () => {
    const container = makeContainer(320, 180);
    const overlay = document.createElement('akemisub-overlay') as AkemiSubOverlay;
    overlays.push(overlay);
    await configure(overlay);
    overlay.setAttribute('for', 'late');
    container.append(overlay);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(overlay.subtitleEngine).toBeNull();
    const ready = whenReady(overlay);
    const video = makeVideo('position:absolute;inset:0;width:100%;height:100%');
    video.id = 'late';
    container.append(video);
    await ready;
    expect(overlay.video).toBe(video);
  });

  it('applies a changed setting without a new engine, and a creation option with one', async () => {
    const { overlay, video } = await wrapping((el) => {
      el.setAttribute('src', blobUrl(VTT));
      el.setAttribute('type', 'vtt');
    });
    const engine = overlay.subtitleEngine;
    await seekTo(video, 0.5);
    await expect.poll(() => captionText(overlay), { timeout: 5000 }).toBe('');
    overlay.setAttribute('time-offset', '600');
    await expect.poll(() => captionText(overlay), { timeout: 5000 }).toBe('Hello there');
    expect(overlay.subtitleEngine).toBe(engine);
    expect(overlay.timeOffset).toBe(600);
    const ready = whenReady(overlay);
    overlay.setAttribute('backend', 'canvas2d');
    await ready;
    expect(overlay.subtitleEngine).not.toBe(engine);
    expect(overlay.subtitleEngine).not.toBeNull();
  });

  it('ignores new fonts and options with the same content, and acts on changed ones', async () => {
    const { overlay } = await wrapping((el) => {
      el.setAttribute('src', blobUrl(VTT));
      el.setAttribute('type', 'vtt');
    });
    const engine = overlay.subtitleEngine;
    const made = workers.made;
    const settle = () => new Promise((resolve) => setTimeout(resolve, 150));
    // equal content in new literals
    overlay.fonts = [{ name: 'Lato', data: await lato() }];
    overlay.options = { createWorker, backend: 'canvas2d' };
    overlay.userStyle = { fontScale: 1.5 };
    await settle();
    overlay.userStyle = { fontScale: 1.5 };
    await settle();
    expect(overlay.subtitleEngine).toBe(engine);
    expect(workers.made).toBe(made);
    // a changed setting inside options goes to setOptions
    overlay.options = { createWorker, backend: 'canvas2d', useMargins: false };
    await settle();
    expect(overlay.subtitleEngine).toBe(engine);
    expect(workers.made).toBe(made);
    // a changed font list starts a new engine
    const ready = whenReady(overlay);
    overlay.fonts = [{ name: 'Lato2', data: await lato() }];
    await ready;
    expect(overlay.subtitleEngine).not.toBe(engine);
    // the new engine may take the worker of the old one
    expect(workers.made).toBeLessThanOrEqual(made + 1);
  });

  it('loads a new track when src changes', async () => {
    const { overlay, video } = await wrapping((el) => {
      el.setAttribute('src', blobUrl(VTT));
      el.setAttribute('type', 'vtt');
    });
    const engine = overlay.subtitleEngine;
    await seekTo(video, 1.5);
    await expect.poll(() => captionText(overlay), { timeout: 5000 }).toBe('Hello there');
    overlay.setAttribute('src', blobUrl('WEBVTT\n\n00:01.000 --> 00:02.000\nSecond\n'));
    await expect.poll(() => captionText(overlay), { timeout: 5000 }).toBe('Second');
    expect(overlay.subtitleEngine).toBe(engine);
    overlay.removeAttribute('src');
    await expect.poll(() => captionText(overlay), { timeout: 5000 }).toBe('');
  });

  it('turns the engine events into akemisub-* events', async () => {
    const { overlay, video } = await wrapping((el) => {
      el.setAttribute('src', blobUrl(SYNC_SCRIPT));
      el.setAttribute('type', 'ass');
    });
    const entered: unknown[] = [];
    overlay.addEventListener('akemisub-cueenter', (event) => {
      entered.push((event as CustomEvent).detail);
    });
    await seekTo(video, 0.75);
    await expect.poll(() => entered.length, { timeout: 5000 }).toBeGreaterThan(0);
    expect(entered[0]).toMatchObject({ type: 'cueenter' });
  });

  it('reports a bad option and a missing track as akemisub-error', async () => {
    const container = makeContainer(320, 180);
    const overlay = document.createElement('akemisub-overlay') as AkemiSubOverlay;
    overlays.push(overlay);
    const video = makeVideo('width:320px;height:180px');
    overlay.append(video);
    await configure(overlay);
    overlay.setAttribute('time-offset', 'soon');
    const bad = whenError(overlay);
    container.append(overlay);
    expect((await bad).code).toBe('invalid-argument');
    expect(overlay.subtitleEngine).toBeNull();
    overlay.removeAttribute('time-offset');
    const missing = whenError(overlay);
    overlay.setAttribute('src', 'http://127.0.0.1:1/missing.vtt');
    expect((await missing).code).toBe('track-load-failed');
  });

  it('says when the worker was terminated after the element is removed', async () => {
    const { overlay } = await wrapping((el) => {
      el.setAttribute('src', blobUrl(SYNC_SCRIPT));
      el.setAttribute('type', 'ass');
    });
    expect(workers.live).toBe(1);
    overlay.remove();
    await overlay.stopped;
    expect(overlay.subtitleEngine).toBeNull();
    // the worker is kept for the next engine, not terminated
    expect(workers.live).toBe(1);
    endParkedWorkers();
    expect(workers.live).toBe(0);
  });

  it('stops on disconnect and starts again on reconnect', async () => {
    const { container, overlay, video } = await wrapping((el) => {
      el.setAttribute('src', blobUrl(SYNC_SCRIPT));
      el.setAttribute('type', 'ass');
    });
    overlay.remove();
    await expect.poll(() => overlay.subtitleEngine).toBeNull();
    await overlay.stopped;
    expect(workers.live).toBe(1);
    expect(layers(overlay).children).toHaveLength(0);
    const ready = whenReady(overlay);
    container.append(overlay);
    await ready;
    expect(workers.made).toBe(1);
    await seekTo(video, 0.75);
    expect(await litAfterSettle(overlay)).toBeGreaterThan(0);
  });

  it('keeps the engine when the element is moved', async () => {
    const { container, overlay } = await wrapping();
    const engine = overlay.subtitleEngine;
    const other = makeContainer(320, 180);
    other.append(overlay);
    container.append(overlay);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(overlay.subtitleEngine).toBe(engine);
  });

  it('leaks no worker, canvas or caption layer over 50 connect and disconnect cycles', async () => {
    const { container, overlay } = await wrapping((el) => {
      el.setAttribute('src', blobUrl(VTT));
      el.setAttribute('type', 'vtt');
    });
    for (let i = 0; i < 50; i++) {
      overlay.remove();
      await overlay.stopped;
      const ready = whenReady(overlay);
      container.append(overlay);
      await ready;
    }
    expect(overlay.subtitleEngine).not.toBeNull();
    // every engine took the worker of the one before
    expect(workers.live).toBe(1);
    expect(workers.made).toBe(1);
    expect(layers(overlay).querySelectorAll('canvas')).toHaveLength(1);
    expect(layers(overlay).querySelectorAll('[data-akemisub-captions]')).toHaveLength(1);
    overlay.remove();
    await expect.poll(() => overlay.subtitleEngine).toBeNull();
    await overlay.stopped;
    endParkedWorkers();
    expect(workers.live).toBe(0);
    expect(layers(overlay).children).toHaveLength(0);
  }, 120_000);
});
