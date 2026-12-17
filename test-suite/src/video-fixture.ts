// Shared by the video host tests: a real <video> in a positioned container, an engine on it, and
// the scripts they play. Call `cleanup` after each test.
import { SubtitleEngine, type VideoHost } from '@akemisub/core';
import { primeCanvases, readCanvas, WorkerTracker } from '../src/browser-engine.ts';

export const supported = 'transferControlToOffscreen' in HTMLCanvasElement.prototype;
export const VIDEO_URL = new URL('../fixtures/video/playback-320x180.webm', import.meta.url).href;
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

export function cleanup(): void {
  for (const fn of cleanups.splice(0)) fn();
  for (const e of engines.splice(0)) e.destroy();
  for (const h of hosts.splice(0)) h.destroy();
  for (const w of tracker.all.splice(0)) w.terminate();
  for (const el of elements.splice(0)) el.remove();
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
      video.remove();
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

export function loadSource(video: HTMLVideoElement): Promise<void> {
  video.src = VIDEO_URL;
  return new Promise<void>((resolve, reject) => {
    video.addEventListener('loadeddata', () => resolve(), { once: true });
    video.addEventListener('error', () => reject(new Error('the test video did not load')), {
      once: true,
    });
  });
}

export function seekTo(video: HTMLVideoElement, seconds: number): Promise<void> {
  return new Promise((resolve) => {
    video.addEventListener('seeked', () => resolve(), { once: true });
    video.currentTime = seconds;
  });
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
