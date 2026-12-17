// Lab only, for the probe-vjs branch: logs each step of the videojs fallback test, to find the one that closes the page.
// M21 gate 2: the Video.js 10 recipe (examples/videojs) with the hls.js and dash.js adapters, on the
// small fixture streams. The captions menu is driven through the player store, as its buttons do.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { commands, server } from 'vitest/browser';
import { type MountedPlayer, mount } from '../examples/videojs/mount.ts';
import { primeCanvases } from '../src/browser-engine.ts';
import { canReadCanvas } from '../src/gpu-features.ts';
import { DASH_URL, HLS_URL, hlsSupported } from '../src/stream-players.ts';
import {
  canLoadTestVideo,
  cleanup,
  lato,
  lit,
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

afterEach(() => {
  for (const player of players.splice(0)) player.stop();
  for (const host of hosts.splice(0)) host.remove();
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

const label = String(import.meta.env['VITE_LAB_LABEL']);
const started = performance.now();
let trace = '';
// the page can die at any step, so each line is also written through the vitest server
async function step(text: string): Promise<void> {
  const line = `${Math.round(performance.now() - started)} ms ${text}`;
  console.log(`PROBE vjs ${line}`);
  trace += `${line}\n`;
  await commands.writeFile('test-suite/results/videojs-close-probe.txt', trace);
}
const modes = (p: MountedPlayer) =>
  [...video(p).textTracks].map((t) => `${t.label}:${t.mode}:${t.cues?.length ?? '-'}`).join(' | ');

describe.runIf(/macos/.test(label) && supported && hlsSupported())('close probe', () => {
  it('walks the fallback test', { timeout: TIMEOUT }, async () => {
    for (const type of [
      'pagehide',
      'beforeunload',
      'error',
      'unhandledrejection',
      'securitypolicyviolation',
    ]) {
      window.addEventListener(
        type,
        (event) => void step(`window ${type} ${String((event as ErrorEvent).message ?? '')}`),
      );
    }
    await step('start');
    const p = await open('hlsjs-video', HLS_URL);
    await step(`opened: ${modes(p)}`);
    await expect.poll(() => state(p).textTrackList.length, { timeout: 10_000 }).toBeGreaterThan(1);
    await step(
      `track list: ${state(p)
        .textTrackList.map((t) => t.label)
        .join(',')}`,
    );
    await chooseOnceStarted(p, 'Other ASS');
    await step(`chose Other ASS: ${modes(p)}`);
    const engine = await engineOf(p);
    await step('engine there');
    await expect.poll(() => p.overlay.src, { timeout: 10_000 }).toBeTruthy();
    await step(`overlay src set: ${modes(p)}`);
    const sources: string[] = [];
    engine.on(
      'native-fallback',
      (event) =>
        void step(`native-fallback ${event.source} active=${event.active} cues=${event.cues}`),
    );
    engine.on('native-fallback', (event) => sources.push(event.source));
    engine.on(
      'error',
      (event) => void step(`engine error ${event.error.code}: ${event.error.message}`),
    );
    await step('about to choose Japanese ASS');
    state(p).selectSubtitlesTrack(
      (state(p).textTrackList.find((t) => t.label === 'Japanese ASS') as { id: string }).id,
    );
    await step(`chose Japanese ASS: ${modes(p)}`);
    for (let i = 0; i < 20 && sources.length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      await step(`wait ${i}: sources=${sources.length} ${modes(p)}`);
    }
    await step(`sources: ${[...new Set(sources)].join(',')}`);
    await step(`labels: ${[...video(p).textTracks].map((t) => t.label).join(',')}`);
    await step('end');
  });
});
