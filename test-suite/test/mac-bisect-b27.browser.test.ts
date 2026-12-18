// Lab only, for the probe-vjs branch. Variant b27, a cut of b19 (the product gets cached currentTime and paused values from just before hls.destroy() until after the release). b19 is: the engine's container is detached from the document, so its canvas is not in layout; the video stays in the page and plays.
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
  await commands.writeFile('test-suite/results/mac-bisect-b27.txt', trace);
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

let cached: { currentTime: number; paused: boolean } | null = null;
let served = 0;

function cacheFor(name: 'currentTime' | 'paused'): void {
  const original = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, name) as PropertyDescriptor;
  Object.defineProperty(HTMLMediaElement.prototype, name, {
    ...original,
    get(this: HTMLMediaElement) {
      if (cached !== null && FROM_PRODUCT.test(new Error().stack ?? '')) {
        served++;
        return cached[name];
      }
      return (original.get as () => unknown).call(this);
    },
  });
}
if (mac) {
  cacheFor('currentTime');
  cacheFor('paused');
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
  cached = { currentTime: video.currentTime, paused: video.paused };
  await step(`round ${round}: window open, cached currentTime ${cached.currentTime.toFixed(2)}, paused ${cached.paused}`);
  hls.destroy();
  await engine.destroy();
  wrap.remove();
  releaseVideo(video);
  cleanup();
  await sleep(100);
  cached = null;
  await step(`round ${round}: window closed, cached values served to the product: ${served}`);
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

describe.runIf(mac && hlsSupported())('b27', () => {
  it('three rounds in one page', { timeout: 180_000 }, run);
});
