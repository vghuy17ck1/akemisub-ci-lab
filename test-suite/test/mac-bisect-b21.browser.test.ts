// Lab only, for the probe-vjs branch. Variant b21, a cut of b19 (everything off together: VideoFrame, rVFC, the listener groups, the presentation getters and the video ResizeObserver). b19 is: the engine's container is detached from the document, so its canvas is not in layout; the video stays in the page and plays.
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
  await commands.writeFile('test-suite/results/mac-bisect-b21.txt', trace);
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


// Listeners that the engine and the host add are skipped, the test's own are kept: the caller is
// told apart by its stack, which names the core or element package.
const FROM_PRODUCT = /packages\/(core|element)\//;
const skipped = new Map<string, number>();

function blockListeners(
  appliesTo: (target: EventTarget) => boolean,
  types: readonly string[],
): void {
  const previous = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (
    this: EventTarget,
    type: string,
    ...rest: unknown[]
  ): void {
    if (types.includes(type) && appliesTo(this) && FROM_PRODUCT.test(new Error().stack ?? '')) {
      skipped.set(type, (skipped.get(type) ?? 0) + 1);
      return;
    }
    (previous as (...args: unknown[]) => void).call(this, type, ...rest);
  } as typeof EventTarget.prototype.addEventListener;
}

function stubGetter(proto: object, name: string, value: unknown): void {
  Object.defineProperty(proto, name, { configurable: true, get: () => value });
}

const offText = (): string => {
  const g = globalThis as { VideoFrame?: unknown };
  const v = HTMLVideoElement.prototype as { requestVideoFrameCallback?: unknown };
  const counted = [...skipped].map(([type, n]) => `${type} x${n}`).join(', ') || 'no listener skipped yet';
  return `VideoFrame ${typeof g.VideoFrame}, requestVideoFrameCallback ${typeof v.requestVideoFrameCallback}, ${counted}`;
};

if (mac) {
  Reflect.deleteProperty(globalThis, 'VideoFrame');
  Reflect.deleteProperty(HTMLVideoElement.prototype, 'requestVideoFrameCallback');
  Reflect.deleteProperty(HTMLVideoElement.prototype, 'cancelVideoFrameCallback');
  blockListeners((target) => target instanceof HTMLMediaElement, ['enterpictureinpicture', 'leavepictureinpicture', 'webkitpresentationmodechanged', 'webkitbeginfullscreen', 'webkitendfullscreen', 'webkitcurrentplaybacktargetiswirelesschanged']);
  blockListeners((target) => target instanceof HTMLMediaElement, ['loadedmetadata', 'resize', 'emptied', 'loadeddata', 'seeked', 'pause', 'play', 'playing', 'ratechange']);
  blockListeners((target) => target instanceof TextTrackList, ['change', 'addtrack', 'removetrack']);
  stubGetter(HTMLMediaElement.prototype, 'remote', undefined);
  stubGetter(HTMLMediaElement.prototype, 'webkitCurrentPlaybackTargetIsWireless', false);
  stubGetter(HTMLVideoElement.prototype, 'webkitPresentationMode', 'inline');
  stubGetter(HTMLVideoElement.prototype, 'webkitDisplayingFullscreen', false);
  const observe = ResizeObserver.prototype.observe;
  ResizeObserver.prototype.observe = function (
    this: ResizeObserver,
    target: Element,
    options?: ResizeObserverOptions,
  ): void {
    if (target instanceof HTMLVideoElement) {
      skipped.set('ResizeObserver.observe(video)', (skipped.get('ResizeObserver.observe(video)') ?? 0) + 1);
      return;
    }
    observe.call(this, target, options);
  };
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
  await step(`round ${round}: attach, container ${container.isConnected ? 'in the document' : 'detached'}; off: ${offText()}`);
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
  hls.destroy();
  await engine.destroy();
  wrap.remove();
  releaseVideo(video);
  cleanup();
  await step(`round ${round}: torn down; off: ${offText()}`);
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

describe.runIf(mac && hlsSupported())('b21', () => {
  it('three rounds in one page', { timeout: 180_000 }, run);
});
