// Shared by the video host tests: a real <video> in a positioned container, an engine on it, and
// the scripts they play. Call `cleanup` after each test.
import { SubtitleEngine, type VideoHost, type WorkerLike } from '@akemisub/core';
import { isParkedWorker } from '@akemisub/core/internal';
import { afterFrames, primeCanvases, readCanvas, WorkerTracker } from '../src/browser-engine.ts';

export const supported = 'transferControlToOffscreen' in HTMLCanvasElement.prototype;
// The H.264 copy of a fixture goes to browsers that cannot play WebM
const webm = document.createElement('video');
const playsWebm =
  webm.canPlayType('video/webm') !== '' || webm.canPlayType('video/webm; codecs="vp8"') !== '';
export function videoUrl(name: string): string {
  return new URL(`../fixtures/video/${name}.${playsWebm ? 'webm' : 'mp4'}`, import.meta.url).href;
}
export const VIDEO_URL = videoUrl('playback-320x180');
export const LATO_URL = new URL('../fonts/files/Lato-Regular.ttf', import.meta.url).href;
export const FRAME_MS = 1000 / 24;

export const HEADER = (width: number, height: number) => `[Script Info]
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Lato,32,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,2,0,0,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

// Events start and end on frames of the 24 fps video (multiples of 12 frames are whole ms).
export const SYNC_SCRIPT = `${HEADER(320, 180)}Dialogue: 0,0:00:00.50,0:00:01.00,Default,,0,0,0,,Sync
Dialogue: 0,0:00:01.50,0:00:02.00,Default,,0,0,0,,Sync
Dialogue: 0,0:00:02.50,0:00:03.00,Default,,0,0,0,,Sync
`;
export const ON_OFF_MS = [500, 1000, 1500, 2000, 2500, 3000];

export const WIDE_SCRIPT = `${HEADER(320, 180)}Dialogue: 0,0:00:00.00,0:00:03.00,Default,,0,0,0,,Wide
`;

export const tracker = new WorkerTracker();
export const engines: SubtitleEngine[] = [];
export const hosts: VideoHost[] = [];
const elements: HTMLElement[] = [];
let latoBytes: Uint8Array | undefined;

export async function lato(): Promise<Uint8Array> {
  latoBytes ??= new Uint8Array(await (await fetch(LATO_URL)).arrayBuffer());
  return latoBytes;
}

const cleanups: (() => void)[] = [];

/** Runs `fn` in `cleanup`, for a player the test made. */
export function onCleanup(fn: () => void): void {
  cleanups.push(fn);
}

// Safari keeps the decoder of a removed video until it is collected
export function releaseVideo(video: HTMLVideoElement): void {
  video.pause();
  video.removeAttribute('src');
  video.load();
}

// Engines end the way an app ends them: their workers park. Only a worker no engine parked or is
// still ending is ended here, one made by hand or left by an engine that failed.
export async function cleanup(): Promise<void> {
  const fns = cleanups.splice(0);
  const ending = engines.splice(0);
  const ownHosts = hosts.splice(0);
  const made = tracker.all.splice(0);
  const ownElements = elements.splice(0);
  for (const fn of fns) fn();
  await Promise.all(ending.map((e) => e.destroy()));
  for (const h of ownHosts) h.destroy();
  for (const w of made) {
    if (!isParkedWorker(w as unknown as WorkerLike) && !tracker.destroying.delete(w)) w.terminate();
  }
  for (const el of ownElements) {
    for (const video of el.querySelectorAll('video')) releaseVideo(video);
    el.remove();
  }
}

export function makeContainer(width: number, height: number): HTMLElement {
  const container = document.createElement('div');
  container.style.cssText = `position:relative;width:${width}px;height:${height}px`;
  document.body.append(container);
  elements.push(container);
  return container;
}

export function makeVideo(container: HTMLElement, style: string): HTMLVideoElement {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.style.cssText = `position:absolute;${style}`;
  container.append(video);
  return video;
}

let canLoad: Promise<boolean> | undefined;

/** False where the browser takes the test video but never loads it (some WebKit builds). */
export function canLoadTestVideo(): Promise<boolean> {
  canLoad ??= new Promise<boolean>((resolve) => {
    const video = document.createElement('video');
    const done = (ok: boolean): void => {
      releaseVideo(video);
      resolve(ok);
    };
    video.muted = true;
    video.addEventListener('loadeddata', () => done(true), { once: true });
    video.addEventListener('error', () => done(false), { once: true });
    setTimeout(() => done(false), 4000);
    video.src = VIDEO_URL;
  });
  return canLoad;
}

function videoState(video: HTMLVideoElement): string {
  const types = [
    ['webm', 'video/webm'],
    ['vp8', 'video/webm; codecs="vp8"'],
    ['h264', 'video/mp4; codecs="avc1.42E01E"'],
  ] as const;
  const plays = types.map(([name, type]) => `${name}=${video.canPlayType(type) || 'no'}`).join(' ');
  return `readyState=${video.readyState} networkState=${video.networkState} error=${video.error?.code ?? 'none'} ${plays} src=${video.currentSrc}`;
}

export function loadSource(video: HTMLVideoElement, url = VIDEO_URL): Promise<void> {
  video.preload = 'auto';
  video.src = url;
  return new Promise<void>((resolve, reject) => {
    const fail = (why: string) => reject(new Error(`the test video ${why}: ${videoState(video)}`));
    const timer = setTimeout(() => fail('did not load in 20 s'), 20_000);
    video.addEventListener(
      'loadeddata',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
    video.addEventListener(
      'error',
      () => {
        clearTimeout(timer);
        fail('did not load');
      },
      { once: true },
    );
  });
}

const SEEK_ATTEMPTS = 3;
const SEEK_TOLERANCE_S = 0.1;

export async function seekTo(video: HTMLVideoElement, seconds: number): Promise<void> {
  // WebKit can report 'seeked' at the old time without moving, so a missed seek is asked again
  for (let attempt = 0; attempt < SEEK_ATTEMPTS; attempt++) {
    await new Promise<void>((resolve) => {
      video.addEventListener('seeked', () => resolve(), { once: true });
      video.currentTime = seconds;
    });
    if (Math.abs(video.currentTime - seconds) < SEEK_TOLERANCE_S) return;
  }
}

/** Resolves when the engine has drawn every frame it asked for and nothing new came for a while. */
export async function settle(engine: SubtitleEngine): Promise<void> {
  let stable = 0;
  let last = -1;
  while (stable < 6) {
    await new Promise((resolve) => setTimeout(resolve, 40));
    const s = engine.stats();
    const done = s.framesDrawn + s.framesUnchanged + s.framesDropped;
    stable = s.framesRequested === last && done >= s.framesRequested ? stable + 1 : 0;
    last = s.framesRequested;
  }
  await primeCanvases();
  await afterFrames();
}

export async function startEngine(
  video: HTMLVideoElement,
  container: HTMLElement,
  script: string,
  extra: { host?: VideoHost } = {},
) {
  const engine = await SubtitleEngine.create({
    ...(extra.host ? { host: extra.host } : { video, container }),
    createWorker: tracker.create,
    backend: 'canvas2d',
    defaultFamily: 'Lato',
  });
  engines.push(engine);
  await engine.setFonts({ fonts: [{ name: 'Lato', data: await lato() }] });
  await engine.select(await engine.load({ text: script }));
  return engine;
}

export function lit(canvas: HTMLCanvasElement): number {
  return readCanvas(canvas).rgba.reduce((n, v, i) => (i % 4 === 3 && v !== 0 ? n + 1 : n), 0);
}
