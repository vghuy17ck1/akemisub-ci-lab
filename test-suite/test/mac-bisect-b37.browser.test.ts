// Lab only, for the probe-vjs branch. Variant b37: a plain worker with no canvas and no context (it only answers a message) is made in each round before the stream attaches and terminated after hls.destroy and the release. Three rounds in one page.
import Hls from 'hls.js';
import { describe, it } from 'vitest';
import { commands } from 'vitest/browser';
import { HLS_URL, hlsSupported } from '../src/stream-players.ts';
import { releaseVideo } from '../src/video-fixture.ts';

const start = performance.now();
let trace = '';

async function step(text: string): Promise<void> {
  trace += `${Math.round(performance.now() - start)} ms ${text}\n`;
  await commands.writeFile('test-suite/results/mac-bisect-b37.txt', trace);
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

const WORKER_SOURCE = `onmessage = (event) => postMessage('pong ' + event.data);`;

let worker: Worker | null = null;

async function makeWorker(): Promise<void> {
  const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }));
  worker = new Worker(url);
  const answer = new Promise<string>((resolve) => {
    (worker as Worker).onmessage = (event) => resolve(String(event.data));
    (worker as Worker).onerror = () => resolve('worker error');
  });
  worker.postMessage('ping');
  await step(`plain worker: ${await answer}`);
  URL.revokeObjectURL(url);
}

async function onePlayer(round: number): Promise<void> {
  const video = document.createElement('video');
  video.muted = true;
  video.setAttribute('playsinline', '');
  video.style.cssText = 'width:320px;height:180px';
  document.body.append(video);
  const hls = new Hls();
  hls.subtitleDisplay = false;
  await makeWorker();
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
  await step(`round ${round}: stream torn down, plain worker still alive`);
  await sleep(300);
  worker?.terminate();
  worker = null;
  await step(`round ${round}: plain worker terminated`);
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
    worker?.terminate();
  }
}

describe.runIf(mac && hlsSupported())('b37', () => {
  it('three rounds in one page', { timeout: 180_000 }, run);
});
