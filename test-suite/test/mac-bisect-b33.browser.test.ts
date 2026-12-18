// Lab only, for the probe-vjs branch. Variant b33: engine direct with a detached container (b19 base), in the dying order (hls.destroy, release, engine.destroy). terminate() on the engine's worker is a no-op that counts calls, so the worker ends only by the close() it calls on itself after 'destroy'.
// Three rounds in one page. Real terminate runs for every worker at the end.
import Hls from 'hls.js';
import { SubtitleEngine, type WorkerLike } from '@akemisub/core';
import { describe, it } from 'vitest';
import { commands } from 'vitest/browser';
import { HLS_URL, hlsSupported } from '../src/stream-players.ts';
import { lato, releaseVideo, SYNC_SCRIPT, tracker } from '../src/video-fixture.ts';

const start = performance.now();
let trace = '';

async function step(text: string): Promise<void> {
  trace += `${Math.round(performance.now() - start)} ms ${text}\n`;
  await commands.writeFile('test-suite/results/mac-bisect-b33.txt', trace);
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

const WORKER_FACTORY = (): Worker => tracker.create() as unknown as Worker;
const DROP_DESTROY = false;
const workers: { worker: Worker; terminate: () => void }[] = [];
let terminateCalls = 0;
let destroyDropped = 0;

function createWorker(): WorkerLike {
  const worker = WORKER_FACTORY();
  const realTerminate = worker.terminate.bind(worker);
  const post = worker.postMessage.bind(worker) as (message: unknown, transfer?: Transferable[]) => void;
  workers.push({ worker, terminate: realTerminate });
  worker.terminate = () => {
    terminateCalls++;
  };
  worker.postMessage = ((message: { type?: string }, transfer?: Transferable[]) => {
    if (DROP_DESTROY && message.type === 'destroy') {
      destroyDropped++;
      return;
    }
    post(message, transfer);
  }) as Worker['postMessage'];
  return worker as unknown as WorkerLike;
}

async function onePlayer(round: number): Promise<void> {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:relative;width:320px;height:180px';
  document.body.append(wrap);
  const video = document.createElement('video');
  video.muted = true;
  video.setAttribute('playsinline', '');
  video.style.cssText = 'width:320px;height:180px';
  wrap.append(video);
  const container = document.createElement('div');
  container.style.cssText = 'position:absolute;inset:0;width:320px;height:180px';
  const hls = new Hls();
  hls.subtitleDisplay = false;
  await step(`round ${round}: attach`);
  hls.loadSource(HLS_URL);
  hls.attachMedia(video);
  await loaded(video);
  await step(`round ${round}: loaded`);
  const engine = await SubtitleEngine.create({
    video,
    container,
    createWorker,
    backend: 'canvas2d',
    defaultFamily: 'Lato',
  });
  await engine.setFonts({ fonts: [{ name: 'Lato', data: await lato() }] });
  await engine.select(await engine.load({ text: SYNC_SCRIPT }));
  await video.play().catch(() => {});
  await sleep(800);
  await step(`round ${round}: played to ${video.currentTime.toFixed(2)}, active events ${engine.stats().activeEvents}`);
  hls.destroy();
  releaseVideo(video);
  wrap.remove();
  await step(`round ${round}: stream torn down, engine still alive`);
  await engine.destroy();
  await step(`round ${round}: engine destroyed, terminate calls ${terminateCalls}, destroy messages dropped ${destroyDropped}`);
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

describe.runIf(mac && hlsSupported())('b33', () => {
  it('three rounds in one page', { timeout: 180_000 }, run);
});
