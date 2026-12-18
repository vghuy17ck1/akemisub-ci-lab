// M21 gate 2: the Video.js 10 recipe (examples/videojs) with the hls.js and dash.js adapters, on the
// small fixture streams. The captions menu is driven through the player store, as its buttons do.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { server } from 'vitest/browser';
import { type MountedPlayer, mount } from '../examples/videojs/mount.ts';
import { primeCanvases } from '../src/browser-engine.ts';
import { canReadCanvas } from '../src/gpu-features.ts';
import { DASH_URL, HLS_URL, hlsSupported } from '../src/stream-players.ts';
import {
  canLoadTestVideo,
  cleanup,
  lato,
  lit,
  releaseVideo,
  SYNC_SCRIPT,
  seekTo,
  settle,
  supported,
  tracker,
} from '../src/video-fixture.ts';

const HIDDEN = 'data-akemisub-native-hidden';
const TIMEOUT = 60_000;

const players: MountedPlayer[] = [];
const hosts: HTMLElement[] = [];
const urls: string[] = [];

beforeEach(async (context) => {
  if (server.browser === 'webkit' && !(await canLoadTestVideo())) context.skip();
});

const ended = new WeakSet<Worker>();
const terminateWorker = Worker.prototype.terminate;
Worker.prototype.terminate = function (this: Worker) {
  ended.add(this);
  terminateWorker.call(this);
};
const trace: string[] = [];
async function step(line: string): Promise<void> {
  trace.push(`${Math.round(performance.now())} ms ${line}`);
  await server.commands.writeFile('results/videojs-ack.txt', `${trace.join('\n')}\n`);
}

afterEach(async () => {
  const mounted = players.splice(0);
  // the overlay ends its engine before anything detaches the stream: WebKit can end the page when a
  // stream is detached under a live engine and a new stream starts
  for (const player of mounted) player.overlay.remove();
  for (const player of mounted) {
    await expect.poll(() => player.overlay.subtitleEngine, { timeout: 5000 }).toBeNull();
  }
  // probe: wait only until every engine worker has been terminated (after its destroyed ack)
  const start = performance.now();
  await expect.poll(() => tracker.all.filter((w) => !ended.has(w)).length, { timeout: 5000 }).toBe(0);
  await step(`${tracker.all.length} workers ended, waited ${Math.round(performance.now() - start)} ms`);
  for (const player of mounted) player.stop();
  for (const host of hosts.splice(0)) host.remove();
  // the video gives its decoder back
  for (const player of mounted) releaseVideo(video(player));
  for (const url of urls.splice(0)) URL.revokeObjectURL(url);
  cleanup();
});

function assFile(): string {
  const url = URL.createObjectURL(new Blob([SYNC_SCRIPT]));
  urls.push(url);
  return url;
}

async function open(tag: 'hlsjs-video' | 'dash-video', src: string) {
  const host = document.createElement('div');
  document.body.append(host);
  hosts.push(host);
  const player = await mount(host, {
    tag,
    src,
    tracks: [
      { label: 'Japanese ASS', language: 'ja', src: assFile(), type: 'ass' },
      { label: 'Other ASS', language: 'en', src: assFile(), type: 'ass' },
    ],
    fonts: [{ name: 'Lato', data: await lato() }],
    createWorker: tracker.create,
  });
  players.push(player);
  return player;
}

const state = (p: MountedPlayer) => p.player.store.state;

function choose(p: MountedPlayer, label: string | null): void {
  if (label === null) {
    state(p).selectSubtitlesTrack(null);
    return;
  }
  const entry = state(p).textTrackList.find((t) => t.label === label);
  expect(entry, `the captions menu lists ${label}`).toBeDefined();
  state(p).selectSubtitlesTrack((entry as { id: string }).id);
}

// hls.js sets the modes of the tracks while it starts, and can undo a choice made at that time
async function chooseOnceStarted(p: MountedPlayer, label: string): Promise<void> {
  await expect
    .poll(
      () => {
        choose(p, label);
        return state(p).textTrackList.find((t) => t.label === label)?.mode;
      },
      { timeout: 10_000 },
    )
    .toBe('showing');
}
const video = (p: MountedPlayer) => p.media.target;
const canvasOf = (p: MountedPlayer) =>
  p.overlay.shadowRoot?.querySelector('canvas') as HTMLCanvasElement;
const captionText = (p: MountedPlayer) =>
  (p.overlay.shadowRoot?.querySelector('[data-akemisub-captions]') as HTMLElement | null)
    ?.shadowRoot?.textContent ?? '';

async function engineOf(p: MountedPlayer) {
  await expect.poll(() => p.overlay.subtitleEngine, { timeout: 10_000 }).not.toBeNull();
  return p.overlay.subtitleEngine as NonNullable<typeof p.overlay.subtitleEngine>;
}

describe.runIf(supported && hlsSupported())('Video.js with hls.js', () => {
  it('lists the placeholders in the captions menu', { timeout: TIMEOUT }, async () => {
    const p = await open('hlsjs-video', HLS_URL);
    await expect
      .poll(() => state(p).textTrackList.map((t) => t.label), { timeout: 10_000 })
      .toEqual(expect.arrayContaining(['Japanese ASS', 'Other ASS']));
    expect(state(p).subtitlesShowing).toBe(false);
  });

  it('renders the ASS track of a placeholder, and "off" hides it', {
    timeout: TIMEOUT,
  }, async () => {
    const p = await open('hlsjs-video', HLS_URL);
    await expect.poll(() => state(p).textTrackList.length, { timeout: 10_000 }).toBeGreaterThan(1);
    await chooseOnceStarted(p, 'Japanese ASS');
    const engine = await engineOf(p);
    await expect.poll(() => state(p).subtitlesShowing).toBe(true);
    await expect.poll(() => p.overlay.src, { timeout: 10_000 }).toBeTruthy();
    await seekTo(video(p), 0.75);
    await settle(engine);
    await primeCanvases([canvasOf(p)]);
    if (canReadCanvas()) expect(lit(canvasOf(p))).toBeGreaterThan(0);
    // the recipe only reads the modes: the menu's choice is what the player shows
    expect(state(p).textTrackList.find((t) => t.label === 'Japanese ASS')?.mode).toBe('showing');

    choose(p, null);
    await expect.poll(() => state(p).subtitlesShowing).toBe(false);
    await expect.poll(() => p.overlay.src, { timeout: 10_000 }).toBeUndefined();
    await seekTo(video(p), 0.8);
    await settle(engine);
    if (canReadCanvas()) expect(lit(canvasOf(p))).toBe(0);
    // none of the tracks was set to `hidden`
    expect([...video(p).textTracks].map((t) => t.mode)).not.toContain('hidden');
  });

  it('gives the fallback cues to the selected placeholder', { timeout: TIMEOUT }, async () => {
    const p = await open('hlsjs-video', HLS_URL);
    await expect.poll(() => state(p).textTrackList.length, { timeout: 10_000 }).toBeGreaterThan(1);
    await chooseOnceStarted(p, 'Other ASS');
    const engine = await engineOf(p);
    await expect.poll(() => p.overlay.src, { timeout: 10_000 }).toBeTruthy();
    const sources: string[] = [];
    engine.on('native-fallback', (event) => sources.push(event.source));
    choose(p, 'Japanese ASS');
    await expect.poll(() => sources.length, { timeout: 10_000 }).toBeGreaterThan(0);
    // a track of the player, not the extra one the engine would make
    expect(new Set(sources)).toEqual(new Set(['provided']));
    expect([...video(p).textTracks].map((t) => t.label)).not.toContain('AkemiSub');
  });

  it('renders a VTT track of the stream with the native rendering hidden', {
    timeout: TIMEOUT,
  }, async () => {
    const p = await open('hlsjs-video', HLS_URL);
    await expect.poll(() => state(p).textTrackList.length, { timeout: 10_000 }).toBeGreaterThan(2);
    await chooseOnceStarted(p, 'Japanese');
    await engineOf(p);
    await expect.poll(() => p.overlay.track?.label, { timeout: 10_000 }).toBe('Japanese');
    // the engine hides the native cues once its select call to the worker has returned, which is
    // after the element took the track
    await expect.poll(() => video(p).hasAttribute(HIDDEN), { timeout: 10_000 }).toBe(true);
    await seekTo(video(p), 0.75);
    await expect.poll(() => captionText(p), { timeout: 15_000 }).toContain('Sync');
    // the player's own state stays true
    expect(state(p).subtitlesShowing).toBe(true);
    choose(p, null);
    await expect.poll(() => video(p).hasAttribute(HIDDEN), { timeout: 10_000 }).toBe(false);
    expect(state(p).subtitlesShowing).toBe(false);
  });

  it('keeps the lines above the control bar while it shows', { timeout: TIMEOUT }, async () => {
    const p = await open('hlsjs-video', HLS_URL);
    // the paused player shows its controls
    await expect
      .poll(() => p.controls.hasAttribute('data-visible'), { timeout: 10_000 })
      .toBe(true);
    const bar = p.controls.querySelector('media-controls-group:last-of-type') as HTMLElement;
    const height = bar.getBoundingClientRect().height;
    expect(height).toBeGreaterThan(0);
    await expect.poll(() => p.overlay.bottomInset).toBe(height);
    // the skin hides the controls after a while, and shows them on activity
    p.controls.removeAttribute('data-visible');
    await expect.poll(() => p.overlay.bottomInset).toBe(0);
    p.controls.setAttribute('data-visible', '');
    await expect.poll(() => p.overlay.bottomInset).toBe(height);
  });
});

describe.runIf(supported && 'MediaSource' in globalThis)('Video.js with dash.js', () => {
  it('renders a VTT track of the stream with the native rendering hidden', {
    timeout: TIMEOUT,
  }, async () => {
    const p = await open('dash-video', DASH_URL);
    await expect.poll(() => state(p).textTrackList.length, { timeout: 15_000 }).toBeGreaterThan(3);
    choose(p, '1');
    await engineOf(p);
    await expect.poll(() => p.overlay.track?.language, { timeout: 10_000 }).toBe('ja');
    await expect.poll(() => video(p).hasAttribute(HIDDEN), { timeout: 10_000 }).toBe(true);
    // the adapter starts the stream, which makes dash.js fetch the text of the track
    const media = p.media as unknown as HTMLMediaElement;
    // not awaited: the promise of an adapter's play() can stay pending while the stream starts
    void media.play().catch(() => {});
    await expect.poll(() => video(p).currentTime, { timeout: 15_000 }).toBeGreaterThan(0.2);
    media.pause();
    await seekTo(video(p), 0.75);
    await expect.poll(() => captionText(p), { timeout: 15_000 }).toContain('Sync');
  });

  it('leaves a TTML track to dash.js', { timeout: TIMEOUT }, async () => {
    const p = await open('dash-video', DASH_URL);
    await expect.poll(() => state(p).textTrackList.length, { timeout: 15_000 }).toBeGreaterThan(3);
    choose(p, '2');
    await expect.poll(() => state(p).subtitlesShowing).toBe(true);
    const engine = await engineOf(p);
    // AkemiSub takes nothing: no live track, no hidden native rendering, nothing drawn
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(p.overlay.track).toBeUndefined();
    expect(p.overlay.src).toBeUndefined();
    expect(video(p).hasAttribute(HIDDEN)).toBe(false);
    await settle(engine);
    expect(lit(canvasOf(p))).toBe(0);
  });
});
