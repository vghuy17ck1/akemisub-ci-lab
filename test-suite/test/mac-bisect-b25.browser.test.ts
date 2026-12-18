// Lab only, for the probe-vjs branch. Variant b25, a cut of b19 (the video is paused and left alone for 300 ms before hls.destroy(), and the reads of currentTime and paused made by the product are counted per phase). b19 is: the engine's container is detached from the document, so its canvas is not in layout; the video stays in the page and plays.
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
  await commands.writeFile('test-suite/results/mac-bisect-b25.txt', trace);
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


// Reads of currentTime and paused that come from the core or element package are counted by the
// phase of the round, found by the stack of the caller.
const FROM_PRODUCT = /packages\/(core|element)\//;
let phase = 'other';
const reads = new Map<string, number>();
const readsText = (): string =>
  [...reads].map(([key, n]) => `${key} x${n}`).join(', ') || 'no product reads';

function countReads(name: 'currentTime' | 'paused'): void {
  const original = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, name) as PropertyDescriptor;
  Object.defineProperty(HTMLMediaElement.prototype, name, {
    ...original,
    get(this: HTMLMediaElement) {
      if (phase !== 'other' && FROM_PRODUCT.test(new Error().stack ?? '')) {
        const key = `${name} in ${phase}`;
        reads.set(key, (reads.get(key) ?? 0) + 1);
      }
      return (original.get as () => unknown).call(this);
    },
  });
}
if (mac) {
  countReads('currentTime');
  countReads('paused');
}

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
  video.pause();
  phase = 'wait';
  await sleep(300);
  phase = 'destroy';
  hls.destroy();
  phase = 'after';
  await step(`round ${round}: paused 300 ms, then hls.destroy(); product reads so far: ${readsText()}`);
  await engine.destroy();
  wrap.remove();
  releaseVideo(video);
  cleanup();
  await sleep(300);
  phase = 'other';
  await step(`round ${round}: torn down; product reads: ${readsText()}`);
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

describe.runIf(mac && hlsSupported())('b25', () => {
  it('three rounds in one page', { timeout: 180_000 }, run);
});
