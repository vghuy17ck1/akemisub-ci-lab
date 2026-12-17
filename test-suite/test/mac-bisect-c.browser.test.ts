// Lab only, for the probe-vjs branch. Variant C: the Video.js recipe as videojs test 2 uses it
// (open, choose the ASS track, draw, choose off) and the teardown of its afterEach, five rounds in
// one page.
import { describe, expect, it } from 'vitest';
import { commands } from 'vitest/browser';
import { type MountedPlayer, mount } from '../examples/videojs/mount.ts';
import { HLS_URL, hlsSupported } from '../src/stream-players.ts';
import {
  cleanup,
  lato,
  releaseVideo,
  SYNC_SCRIPT,
  seekTo,
  settle,
  tracker,
} from '../src/video-fixture.ts';

const start = performance.now();
let trace = '';

async function step(text: string): Promise<void> {
  trace += `${Math.round(performance.now() - start)} ms ${text}\n`;
  await commands.writeFile('test-suite/results/mac-bisect-c.txt', trace);
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function loaded(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve, reject) => {
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) return resolve();
    const timer = setTimeout(() => reject(new Error('no loadeddata in 30 s')), 30_000);
    video.addEventListener(
      'loadeddata',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

const mac = /macos/.test(String(import.meta.env['VITE_LAB_LABEL']));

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

async function onePlayer(round: number): Promise<void> {
  const host = document.createElement('div');
  document.body.append(host);
  const urls: string[] = [];
  const assFile = (): string => {
    const url = URL.createObjectURL(new Blob([SYNC_SCRIPT]));
    urls.push(url);
    return url;
  };
  const p = await mount(host, {
    tag: 'hlsjs-video',
    src: HLS_URL,
    tracks: [
      { label: 'Japanese ASS', language: 'ja', src: assFile(), type: 'ass' },
      { label: 'Other ASS', language: 'en', src: assFile(), type: 'ass' },
    ],
    fonts: [{ name: 'Lato', data: await lato() }],
    createWorker: tracker.create,
  });
  const video = p.media.target;
  await step(`round ${round}: mounted`);
  await expect.poll(() => state(p).textTrackList.length, { timeout: 10_000 }).toBeGreaterThan(1);
  await step(`round ${round}: menu lists ${state(p).textTrackList.length} tracks`);
  await expect
    .poll(
      () => {
        choose(p, 'Japanese ASS');
        return state(p).textTrackList.find((t) => t.label === 'Japanese ASS')?.mode;
      },
      { timeout: 10_000 },
    )
    .toBe('showing');
  await step(`round ${round}: Japanese ASS showing`);
  await expect.poll(() => p.overlay.subtitleEngine, { timeout: 10_000 }).not.toBeNull();
  const engine = p.overlay.subtitleEngine as NonNullable<typeof p.overlay.subtitleEngine>;
  await expect.poll(() => p.overlay.src, { timeout: 10_000 }).toBeTruthy();
  await seekTo(video, 0.75);
  await settle(engine);
  await step(`round ${round}: ASS drawn, ${engine.stats().activeEvents} active`);
  choose(p, null);
  await expect.poll(() => p.overlay.src, { timeout: 10_000 }).toBeUndefined();
  await seekTo(video, 0.8);
  await settle(engine);
  await step(`round ${round}: off`);
  p.stop();
  host.remove();
  await expect.poll(() => p.overlay.subtitleEngine, { timeout: 5000 }).toBeNull();
  await step(`round ${round}: player removed`);
  releaseVideo(video);
  for (const url of urls) URL.revokeObjectURL(url);
  cleanup();
  await step(`round ${round}: torn down`);
}

async function run(): Promise<void> {
  for (let round = 1; round <= 5; round++) {
    try {
      await onePlayer(round);
    } catch (error) {
      await step(`round ${round}: error ${String(error)}`);
      throw error;
    }
  }
  await step('end');
}

describe.runIf(mac && hlsSupported())('Video.js recipe as test 2 uses it', () => {
  it('five rounds in one page', { timeout: 180_000 }, run);
});
