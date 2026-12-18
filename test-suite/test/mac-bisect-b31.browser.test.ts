// Lab only, for the probe-vjs branch. Variant b31: no engine; each round makes a plain worker with a 2d OffscreenCanvas context, and ends it after hls.destroy and the release (the dying order of the engine), three rounds in one page.
import Hls from 'hls.js';
import { describe, it } from 'vitest';
import { commands } from 'vitest/browser';
import { HLS_URL, hlsSupported } from '../src/stream-players.ts';
import { releaseVideo } from '../src/video-fixture.ts';

const start = performance.now();
let trace = '';

async function step(text: string): Promise<void> {
  trace += `${Math.round(performance.now() - start)} ms ${text}\n`;
  await commands.writeFile('test-suite/results/mac-bisect-b31.txt', trace);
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
onmessage = (event) => {
  const canvas = event.data;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    postMessage('no 2d context in the worker');
    return;
  }
  ctx.fillStyle = 'red';
  ctx.fillRect(0, 0, 320, 180);
  ctx.putImageData(ctx.createImageData(64, 64), 0, 0);
  postMessage('drawn');
};`;

let worker: Worker | null = null;
let canvas: HTMLCanvasElement | null = null;

async function holdContext(): Promise<void> {
  canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 180;
  document.body.append(canvas);
  const offscreen = canvas.transferControlToOffscreen();
  const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }));
  worker = new Worker(url);
  const answer = new Promise<string>((resolve) => {
    (worker as Worker).onmessage = (event) => resolve(String(event.data));
    (worker as Worker).onerror = () => resolve('worker error');
  });
  worker.postMessage(offscreen, [offscreen]);
  await step(`worker context: ${await answer}`);
  URL.revokeObjectURL(url);
}

async function release(): Promise<void> {
  worker?.terminate();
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
  await step(`round ${round}: worker terminated and canvas removed`);
}

async function run(): Promise<void> {
  for (let round = 1; round <= 3; round++) {
    try {
      await onePlayer(round);
    } catch (error) {
      await step(`round ${round}: error ${String(error)}`);
      throw error;
    }
  }
  await step('end');
}

describe.runIf(mac && hlsSupported())('hls.js rounds beside a worker WebGL2 context', () => {
  it('three rounds in one page', { timeout: 180_000 }, run);
});
