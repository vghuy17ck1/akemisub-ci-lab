// Lab only: standalone repros with no product code. Each step is written out before it happens,
// with the wall-clock time, as a kill ends the page.
import Hls from 'hls.js';
import { commands } from 'vitest/browser';
import { HLS_URL } from '../src/stream-players.ts';
import { releaseVideo, VIDEO_URL } from '../src/video-fixture.ts';

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const lines: string[] = [];
let file = '';
export async function step(text: string): Promise<void> {
  lines.push(`${new Date().toISOString()}  ${text}`);
  await commands.writeFile(file, `${lines.join('\n')}\n`);
}
export function start(name: string): Promise<void> {
  file = `test-suite/results/${name}.txt`;
  return step(`start ${name}`);
}

const WORKER = `
let gl, ctx, canvas, timer, beat, last;
self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') {
    canvas = m.canvas;
    if (m.kind === 'webgl2') gl = canvas.getContext('webgl2');
    if (m.kind === '2d') ctx = canvas.getContext('2d');
    let n = 0;
    timer = setInterval(() => {
      n++;
      if (gl) { gl.clearColor((n % 10) / 10, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
      if (ctx) { ctx.clearRect(0, 0, 320, 180); ctx.fillRect(n % 300, 10, 20, 20); }
    }, 16);
    self.postMessage({ type: 'ready' });
  }
  if (m.type === 'destroy') {
    clearInterval(timer);
    if (gl && m.lose) gl.getExtension('WEBGL_lose_context')?.loseContext();
    gl = ctx = canvas = undefined;
    self.postMessage({ type: 'destroyed' });
  }
};
last = performance.now();
beat = setInterval(() => {
  const now = performance.now();
  if (now - last > 2000) self.postMessage({ type: 'gap', ms: Math.round(now - last) });
  last = now;
}, 100);
`;

export function makeWorker(): Worker {
  const worker = new Worker(URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' })));
  worker.addEventListener('message', (e) => {
    if (e.data.type === 'gap') void step(`worker timer gap ${e.data.ms} ms`);
  });
  return worker;
}

export function ask(worker: Worker, message: object, want: string, transfer: Transferable[] = []): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${want} in 40 s`)), 40_000);
    const on = (e: MessageEvent): void => {
      if (e.data.type !== want) return;
      clearTimeout(timer);
      worker.removeEventListener('message', on);
      resolve();
    };
    worker.addEventListener('message', on);
    worker.postMessage(message, transfer);
  });
}

export function pageCanvas(): { element: HTMLCanvasElement; offscreen: OffscreenCanvas } {
  const element = document.createElement('canvas');
  element.width = 320;
  element.height = 180;
  document.body.append(element);
  return { element, offscreen: element.transferControlToOffscreen() };
}

export function media(source: 'hls' | 'mp4') {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.style.cssText = 'width:320px;height:180px';
  document.body.append(video);
  const loaded = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no loadeddata in 20 s')), 20_000);
    video.addEventListener('loadeddata', () => { clearTimeout(timer); resolve(); }, { once: true });
  });
  let hls: Hls | undefined;
  if (source === 'hls') {
    hls = new Hls();
    hls.loadSource(HLS_URL);
    hls.attachMedia(video);
  } else {
    video.src = VIDEO_URL;
  }
  const detach = (): void => {
    hls?.destroy();
    releaseVideo(video);
    video.remove();
  };
  return { video, loaded, detach };
}
