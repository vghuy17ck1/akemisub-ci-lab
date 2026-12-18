// Lab only, for the probe-vjs branch. Variant b36: as b35, but the worker holds a WebGL2 context and, after hls.destroy and the release, calls WEBGL_lose_context.loseContext() and drops its refs, with no terminate. Three rounds in one page; the workers are terminated at the end.
import Hls from 'hls.js';
import { describe, it } from 'vitest';
import { commands } from 'vitest/browser';
import { HLS_URL, hlsSupported } from '../src/stream-players.ts';
import { releaseVideo } from '../src/video-fixture.ts';

const start = performance.now();
let trace = '';

async function step(text: string): Promise<void> {
  trace += `${Math.round(performance.now() - start)} ms ${text}\n`;
  await commands.writeFile('test-suite/results/mac-bisect-b36.txt', trace);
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

const WORKER_SOURCE = `
let canvas = null;
let gl = null;
onmessage = (event) => {
  if (event.data === 'release') {
    const ext = gl && gl.getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
    canvas.width = 0;
    canvas.height = 0;
    gl = null;
    canvas = null;
    postMessage(ext ? 'released, context lost' : 'released, no WEBGL_lose_context');
    return;
  }
  canvas = event.data;
  gl = canvas.getContext('webgl2');
  if (!gl) {
    postMessage('no webgl2 context in the worker');
    return;
  }
  gl.clearColor(1, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.finish();
  postMessage('drawn');
};`;

const workers: Worker[] = [];
let worker: Worker | null = null;
let canvas: HTMLCanvasElement | null = null;

function nextMessage(target: Worker): Promise<string> {
  return new Promise<string>((resolve) => {
    target.onmessage = (event) => resolve(String(event.data));
    target.onerror = () => resolve('worker error');
  });
}

async function holdContext(): Promise<void> {
  canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 180;
  document.body.append(canvas);
  const offscreen = canvas.transferControlToOffscreen();
  const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }));
  worker = new Worker(url);
  workers.push(worker);
  const answer = nextMessage(worker);
  worker.postMessage(offscreen, [offscreen]);
  await step(`worker context: ${await answer}`);
  URL.revokeObjectURL(url);
}

async function release(): Promise<void> {
  if (!worker) return;
  const answer = nextMessage(worker);
  worker.postMessage('release');
  await step(`worker said: ${await answer}`);
  canvas?.remove();
}

async function onePlayer(round: number): Promise<void> {
  const video = document.createElement('video');
  video.muted = true;
  video.setAttribute('playsinline', '');
  video.style.cssText = 'width:320px;height:180px';
  document.body.append(video);
  const hls = new Hls();
  hls.subtitleDisplay = false;
  await holdContext();
  await step(`round ${round}: attach`);
  hls.loadSource(HLS_URL);
  hls.attachMedia(video);
  await loaded(video);
  await step(`round ${round}: loaded`);
  await video.play().catch(() => {});
  await sleep(800);
  await step(`round ${round}: played to ${video.currentTime.toFixed(2)}`);
  hls.destroy();
  releaseVideo(video);
  video.remove();
  await step(`round ${round}: stream torn down, worker context still alive`);
  await sleep(300);
  await release();
  await step(`round ${round}: context released, worker alive (${workers.length} workers)`);
  await sleep(300);
}

async function run(): Promise<void> {
  try {
    for (let round = 1; round <= 3; round++) {
      try {
        await onePlayer(round);
      } catch (error) {
        await step(`round ${round}: error ${String(error)}`);
        throw error;
      }
    }
    await step('end');
  } finally {
    for (const w of workers) w.terminate();
  }
}

describe.runIf(mac && hlsSupported())('b36', () => {
  it('three rounds in one page', { timeout: 180_000 }, run);
});
