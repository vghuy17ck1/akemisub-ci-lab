// The checks of the sync tests, for any way of loading the video: progressive, hls.js or dash.js.
// `open` loads the source into the video and resolves when its first frame is ready.
import type { SubtitleEngine } from '@akemisub/core';
import { expect } from 'vitest';
import {
  FRAME_MS,
  lit,
  makeContainer,
  makeVideo,
  ON_OFF_MS,
  SYNC_SCRIPT,
  seekTo,
  settle,
  startEngine,
} from './video-fixture.ts';

export type OpenVideo = (video: HTMLVideoElement) => Promise<void>;

interface Seen {
  timeMs: number;
  active: number;
  presentedMs: number;
}

// Plays from `from` ms at `rate` until `until` ms and returns what the engine drew.
async function play(
  engine: SubtitleEngine,
  video: HTMLVideoElement,
  from: number,
  until: number,
  rate: number,
): Promise<{ seen: Seen[]; presented: number[] }> {
  await seekTo(video, from / 1000);
  video.playbackRate = rate;
  await settle(engine);
  const seen: Seen[] = [];
  const presented: number[] = [];
  let presentedMs = from;
  const onPresented = (_now: number, metadata: { mediaTime: number }): void => {
    presentedMs = Math.round(metadata.mediaTime * 1000);
    presented.push(presentedMs);
    video.requestVideoFrameCallback(onPresented);
  };
  video.requestVideoFrameCallback(onPresented);
  const off = engine.on('render', (e) => {
    seen.push({ timeMs: e.timeMs, active: e.activeEvents, presentedMs });
  });
  await video.play();
  await expect
    .poll(() => video.currentTime * 1000, { timeout: 15_000, interval: 20 })
    .toBeGreaterThan(until);
  video.pause();
  // the frames still on their way count too
  await settle(engine);
  off();
  return { seen, presented };
}

/** Plays at `rate`: every transition of the script is drawn within one frame of the video. */
export async function checkSyncAtRate(open: OpenVideo, rate: number): Promise<void> {
  const container = makeContainer(320, 180);
  const video = makeVideo(container, 'inset:0;width:100%;height:100%');
  await open(video);
  const engine = await startEngine(video, container, SYNC_SCRIPT);
  const from = 300;
  const until = rate === 0.5 ? 1100 : 3100;
  const { seen, presented } = await play(engine, video, from, until, rate);
  for (const at of ON_OFF_MS.filter((t) => t > from && t < until)) {
    const wantActive = ON_OFF_MS.indexOf(at) % 2 === 0 ? 1 : 0;
    const before = seen.filter((s) => s.timeMs < at).at(-1);
    const first = seen.find((s) => s.timeMs >= at);
    expect(first, `a frame at or after ${at} ms`).toBeDefined();
    // a frame for a time decides the state by that time alone
    expect(before?.active, `state before ${at} ms`).toBe(1 - wantActive);
    expect(first?.active, `state at ${at} ms`).toBe(wantActive);
    // a frame the video itself did not present (it drops frames under load) is not the engine's
    const shown = presented.find((ms) => ms >= at) ?? at;
    const skipped = Math.round(((first?.timeMs ?? at) - shown) / FRAME_MS);
    const lag = Math.round(((first?.presentedMs ?? at) - (first?.timeMs ?? at)) / FRAME_MS);
    expect(skipped, `frames skipped at ${at} ms`).toBeLessThanOrEqual(1);
    expect(lag, `frames behind the video at ${at} ms`).toBeLessThanOrEqual(1);
  }
}

/** After seeks and a pause the frame time is the exact time and the canvas agrees. */
export async function checkExactAfterSeeks(open: OpenVideo): Promise<void> {
  const container = makeContainer(320, 180);
  const video = makeVideo(container, 'inset:0;width:100%;height:100%');
  await open(video);
  const engine = await startEngine(video, container, SYNC_SCRIPT);
  const canvas = container.querySelector('canvas') as HTMLCanvasElement;
  let last: Seen | undefined;
  engine.on('render', (e) => {
    last = { timeMs: e.timeMs, active: e.activeEvents, presentedMs: 0 };
  });
  // [seek to, subtitle expected]
  for (const [seconds, shown] of [
    [0.75, true],
    [1.25, false],
    [1.75, true],
    [2.125, false],
    [2.75, true],
  ] as const) {
    await seekTo(video, seconds);
    await settle(engine);
    expect(last?.timeMs, `frame time after a seek to ${seconds}`).toBe(
      Math.floor(video.currentTime * 1000 + 1e-6),
    );
    expect(last?.active).toBe(shown ? 1 : 0);
    expect(lit(canvas) > 0, `ink at ${seconds}`).toBe(shown);
  }
  await seekTo(video, 0.3);
  await video.play();
  await expect.poll(() => video.currentTime, { interval: 20 }).toBeGreaterThan(0.7);
  video.pause();
  await settle(engine);
  expect(last?.timeMs).toBe(Math.floor(video.currentTime * 1000 + 1e-6));
  expect(lit(canvas) > 0).toBe(last?.active === 1);
}
