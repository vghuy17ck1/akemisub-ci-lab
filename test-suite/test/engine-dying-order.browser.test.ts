// The engine ends after the stream detached, three rounds on one page. WebKit can end the page
// when a worker ends with no stream loaded and one attaches soon after, so the engine's worker waits
// until a video has data. Each round has a new <video>, as an app that makes one per episode.
import Hls from 'hls.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { server } from 'vitest/browser';
import { HLS_URL, hlsSupported } from '../src/stream-players.ts';
import {
  canLoadTestVideo,
  cleanup,
  releaseVideo,
  SYNC_SCRIPT,
  startEngine,
  supported,
  tracker,
} from '../src/video-fixture.ts';

const ROUNDS = 3;
const TIMEOUT = 120_000;

beforeEach(async (context) => {
  if (server.browser === 'webkit' && !(await canLoadTestVideo())) context.skip();
});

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

// `engineFirst`: the engine is there before the stream has data, so it hears loadeddata
async function round(waitMs: number, engineFirst: boolean): Promise<void> {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:relative;width:320px;height:180px';
  document.body.append(wrap);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.style.cssText = 'width:320px;height:180px';
  wrap.append(video);
  // the container stays out of the page, so only the video is in layout
  const container = document.createElement('div');
  container.style.cssText = 'position:absolute;inset:0;width:320px;height:180px';
  const hls = new Hls();
  hls.subtitleDisplay = false;
  hls.loadSource(HLS_URL);
  hls.attachMedia(video);
  if (!engineFirst) await loaded(video);
  const engine = await startEngine(video, container, SYNC_SCRIPT);
  await loaded(video);
  await video.play().catch(() => {});
  await sleep(800);
  hls.destroy();
  wrap.remove();
  releaseVideo(video);
  await sleep(waitMs);
  await engine.destroy();
}

afterEach(cleanup);

describe.runIf(supported && hlsSupported())('an engine that ends after its stream detached', () => {
  it.each([
    ['at once', 0],
    ['one second later', 1000],
  ])('survives three rounds, ending %s', { timeout: TIMEOUT }, async (_name, waitMs) => {
    const created = tracker.created;
    const first = tracker.all.length;
    for (let i = 0; i < ROUNDS; i++) await round(waitMs, i === ROUNDS - 1);
    expect(tracker.created - created).toBe(ROUNDS);
    // every worker but the last one ended when the next round's video had data
    const earlier = tracker.all.slice(first, -1);
    expect(earlier.filter((w) => tracker.ended.has(w))).toHaveLength(ROUNDS - 1);
    // no stream is loaded now, so the last one waits, and ends when the next one has data
    const last = tracker.all.at(-1) as Worker;
    await sleep(2000);
    expect(tracker.ended.has(last)).toBe(false);
    await round(waitMs, true);
    expect(tracker.ended.has(last)).toBe(true);
  });
});
