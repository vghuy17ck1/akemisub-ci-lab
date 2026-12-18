// Lab only, for the probe-vjs branch. Variant b29: the stream switch an app does. One video and one
// engine (direct, detached container) stay for all rounds. Each round destroys hls.js on that
// video, then a new Hls attaches to the same video and plays 0.8 s. Three rounds in one page.
import Hls from 'hls.js';
import { describe, it } from 'vitest';
import { commands } from 'vitest/browser';
import { HLS_URL, hlsSupported } from '../src/stream-players.ts';
import { cleanup, releaseVideo, SYNC_SCRIPT, startEngine } from '../src/video-fixture.ts';

const start = performance.now();
let trace = '';

async function step(text: string): Promise<void> {
  trace += `${Math.round(performance.now() - start)} ms ${text}\n`;
  await commands.writeFile('test-suite/results/mac-bisect-b29.txt', trace);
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

async function run(): Promise<void> {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:relative;width:320px;height:180px';
  document.body.append(wrap);
  const video = document.createElement('video');
  video.muted = true;
  video.setAttribute('playsinline', '');
  video.style.cssText = 'width:320px;height:180px';
  wrap.append(video);
  // the container is never put in the document
  const container = document.createElement('div');
  container.style.cssText = 'position:absolute;inset:0;width:320px;height:180px';
  const engine = await startEngine(video, container, SYNC_SCRIPT);
  await step(`engine started on the video, container in the document: ${container.isConnected}`);
  let hls: Hls | null = null;
  for (let round = 1; round <= 3; round++) {
    try {
      if (hls !== null) {
        hls.destroy();
        await step(`round ${round}: previous hls.js destroyed, readyState ${video.readyState}`);
        for (let i = 0; i < 100 && video.readyState !== 0; i++) await sleep(20);
        await step(`round ${round}: readyState ${video.readyState}, src ${video.getAttribute('src') ?? 'none'}`);
      }
      hls = new Hls();
      hls.subtitleDisplay = false;
      await step(`round ${round}: attach`);
      hls.loadSource(HLS_URL);
      hls.attachMedia(video);
      await loaded(video);
      await step(`round ${round}: loaded`);
      await video.play().catch(() => {});
      await sleep(800);
      await step(`round ${round}: played to ${video.currentTime.toFixed(2)}`);
    } catch (error) {
      await step(`round ${round}: error ${String(error)}`);
      throw error;
    }
  }
  hls?.destroy();
  await engine.destroy();
  wrap.remove();
  releaseVideo(video);
  cleanup();
  await step('end');
}

describe.runIf(mac && hlsSupported())('b29', () => {
  it('three rounds in one page', { timeout: 180_000 }, run);
});
