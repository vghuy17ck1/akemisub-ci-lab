// Lab only, for the probe-vjs branch. Variant b28, a cut of b19 (the engine of each round stays alive until the three rounds are over). b19 is: the engine's container is detached from the document, so its canvas is not in layout; the video stays in the page and plays.
// SubtitleEngine.create is called directly, with no <akemisub-overlay>, on the video of a plain
// hls.js round. Three rounds in one page.
import Hls from 'hls.js';
import { describe, it } from 'vitest';
import { commands } from 'vitest/browser';
import { HLS_URL, hlsSupported } from '../src/stream-players.ts';
import { cleanup, releaseVideo, SYNC_SCRIPT, startEngine } from '../src/video-fixture.ts';

const start = performance.now();
let trace = '';

async function step(text: string): Promise<void> {
  trace += `${Math.round(performance.now() - start)} ms ${text}\n`;
  await commands.writeFile('test-suite/results/mac-bisect-b28.txt', trace);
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

const kept: { destroy(): Promise<void> | void }[] = [];

async function onePlayer(round: number): Promise<void> {
  // the video is in the page in both variants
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
  // the container is never put in the document
  const hls = new Hls();
  hls.subtitleDisplay = false;
  await step(`round ${round}: attach, container ${container.isConnected ? 'in the document' : 'detached'}`);
  hls.loadSource(HLS_URL);
  hls.attachMedia(video);
  await loaded(video);
  await step(`round ${round}: loaded`);
  const engine = await startEngine(video, container, SYNC_SCRIPT);
  const canvases = [...container.querySelectorAll('canvas')];
  await step(`round ${round}: engine started, ${canvases.length} canvases, in the document: ${canvases.map((c) => c.isConnected).join('/')}, container in the document: ${container.isConnected}`);
  await video.play().catch(() => {});
  await sleep(800);
  await step(`round ${round}: played to ${video.currentTime.toFixed(2)}, active events ${engine.stats().activeEvents}`);
  kept.push(engine);
  hls.destroy();
  wrap.remove();
  releaseVideo(video);
  await step(`round ${round}: hls.js destroyed and the video released, engines still alive: ${kept.length}`);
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
  await step('rounds over');
  for (const engine of kept) await engine.destroy();
  cleanup();
  await step('end, engines destroyed');
}

describe.runIf(mac && hlsSupported())('b28', () => {
  it('three rounds in one page', { timeout: 180_000 }, run);
});
