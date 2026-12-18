// M19 gate 2: the plain HTML, React, Vue and Svelte examples in test-suite/examples, each mounted in
// a page and shown to draw captions over its video and to clean up when it is removed.
import { type EngineFontSource, endParkedWorkers, type WorkerLike } from '@akemisub/core';
import type { AkemiSubOverlay } from '@akemisub/element';
import '@akemisub/element/define';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { server } from 'vitest/browser';
import htmlSource from '../examples/html/index.html?raw';
import { mount as mountReact } from '../examples/react/mount.tsx';
import { mount as mountSvelte } from '../examples/svelte/mount.ts';
import { mount as mountVue } from '../examples/vue/mount.ts';
import {
  canLoadTestVideo,
  cleanup,
  lato,
  lit,
  makeContainer,
  SYNC_SCRIPT,
  seekTo,
  tracker,
  VIDEO_URL,
} from '../src/video-fixture.ts';

const VTT = 'WEBVTT\n\n00:01.000 --> 00:02.000\nHello there\n';

// The tests that play the video are skipped in WebKit when it never loads there. Other browsers fail.
beforeEach(endParkedWorkers);

beforeEach(async (context) => {
  live = 0;
  if (server.browser === 'webkit' && !(await canLoadTestVideo())) context.skip();
});

const urls: string[] = [];
const stops: (() => void)[] = [];
let stop: () => void = () => {};
// workers started and not yet stopped, in the current test
let live = 0;

afterEach(async () => {
  stop();
  stop = () => {};
  for (const stop of stops.splice(0)) stop();
  for (const url of urls.splice(0)) URL.revokeObjectURL(url);
  await cleanup();
});

function blobUrl(text: string): string {
  const url = URL.createObjectURL(new Blob([text]));
  urls.push(url);
  return url;
}

function createWorker(): WorkerLike {
  const worker = tracker.create();
  live++;
  const terminate = worker.terminate.bind(worker);
  let stopped = false;
  worker.terminate = () => {
    if (!stopped) live--;
    stopped = true;
    terminate();
  };
  return worker;
}

const options = { createWorker, backend: 'canvas2d' } as const;

async function fonts(): Promise<EngineFontSource[]> {
  return [{ name: 'Lato', data: await lato() }];
}

const textOf = (overlay: AkemiSubOverlay): string =>
  (
    overlay.shadowRoot?.getElementById('layers')?.querySelector('[data-akemisub-captions]')
      ?.shadowRoot?.textContent ?? ''
  )
    .replace('Xg', '')
    .trim();

function overlayIn(container: HTMLElement, selector = 'akemisub-overlay'): AkemiSubOverlay {
  return container.querySelector(selector) as AkemiSubOverlay;
}

async function showsCaptions(overlay: AkemiSubOverlay): Promise<void> {
  const video = overlay.video as HTMLVideoElement;
  await expect.poll(() => video.readyState, { timeout: 5000 }).toBeGreaterThanOrEqual(2);
  await seekTo(video, 1.5);
  await expect.poll(() => textOf(overlay), { timeout: 5000 }).toBe('Hello there');
}

async function removed(overlay: AkemiSubOverlay): Promise<void> {
  await expect.poll(() => overlay.subtitleEngine).toBeNull();
  await overlay.stopped;
}

// the engines kept their workers for the next engine, so those are ended here
function workersEnded(): void {
  endParkedWorkers();
  expect(live).toBe(0);
}

describe('framework examples', () => {
  it('plain HTML: the wrapping form and `for`', async () => {
    const container = makeContainer(400, 300);
    // the snippet without its script blocks, which the test page replaces
    container.innerHTML = htmlSource
      .replace(/<script[\s\S]*?<\/script>/g, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replaceAll('movie.mp4', VIDEO_URL)
      .replace('captions.vtt', blobUrl(VTT))
      .replace('captions.ass', blobUrl(SYNC_SCRIPT));
    for (const video of container.querySelectorAll('video')) video.muted = true;
    const wrapping = overlayIn(container, 'akemisub-overlay:not([for])');
    const separate = overlayIn(container, 'akemisub-overlay[for]');
    for (const overlay of [wrapping, separate]) {
      overlay.options = options;
      overlay.fonts = await fonts();
    }
    stops.push(() => container.replaceChildren());
    await showsCaptions(wrapping);
    const video = separate.video as HTMLVideoElement;
    await expect.poll(() => video.readyState, { timeout: 5000 }).toBeGreaterThanOrEqual(2);
    await seekTo(video, 0.75);
    // the engine starts again for each property set above, so the canvas is looked up each time
    const canvas = () => separate.shadowRoot?.querySelector('canvas') as HTMLCanvasElement;
    // settling the engine found now can settle one that the next property set replaces, so the
    // engine and the canvas are looked up on every poll until the caption is drawn
    await expect.poll(() => lit(canvas()), { timeout: 5000 }).toBeGreaterThan(0);
    container.replaceChildren();
    await removed(wrapping);
    await removed(separate);
    workersEnded();
  });

  const frameworks = [
    ['React', mountReact, 'onReady'],
    ['Vue', mountVue, 'onReady'],
    ['Svelte', mountSvelte, 'onready'],
  ] as const;

  it.each(frameworks)(
    '%s: draws captions and stops when unmounted',
    async (_name, mount, ready) => {
      const container = makeContainer(400, 300);
      const props = {
        videoSrc: VIDEO_URL,
        captions: blobUrl(VTT),
        fonts: await fonts(),
        options,
      };
      const started = new Promise<void>((resolve) => {
        stop = mount(container, { ...props, [ready]: resolve });
      });
      await started;
      const overlay = overlayIn(container);
      await showsCaptions(overlay);
      stop();
      stop = () => {};
      expect(container.querySelector('akemisub-overlay')).toBeNull();
      await removed(overlay);
      workersEnded();
    },
  );
});
