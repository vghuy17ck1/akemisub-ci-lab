// Lab only, for the probe-vjs branch. Variant b9, a cut of B (b6, b7 and b8 together). B is: a plain <video> with plain hls.js, wrapped by an
// <akemisub-overlay> that shows an ASS track and has a placeholder track as its native fallback,
// three rounds in one page.
import '@akemisub/element/define';
import type { AkemiSubOverlay } from '@akemisub/element';
import Hls from 'hls.js';
import { describe, expect, it } from 'vitest';
import { commands } from 'vitest/browser';
import { HLS_URL, hlsSupported } from '../src/stream-players.ts';
import {
  cleanup,
  lato,
  releaseVideo,
  SYNC_SCRIPT,
  seekTo,
  settle,
  tracker,
} from '../src/video-fixture.ts';

const start = performance.now();
let trace = '';

async function step(text: string): Promise<void> {
  trace += `${Math.round(performance.now() - start)} ms ${text}\n`;
  await commands.writeFile('test-suite/results/mac-bisect-b9.txt', trace);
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

const skippedText = (): string =>
  [...skipped].map(([type, count]) => `${type} x${count}`).join(', ') || 'nothing yet';

function stubGetter(proto: object, name: string, value: unknown): void {
  Object.defineProperty(proto, name, { configurable: true, get: () => value });
}

const mac = /macos/.test(String(import.meta.env['VITE_LAB_LABEL']));

if (mac) {
  blockListeners((target) => target instanceof HTMLMediaElement, ['enterpictureinpicture', 'leavepictureinpicture', 'webkitpresentationmodechanged', 'webkitbeginfullscreen', 'webkitendfullscreen', 'webkitcurrentplaybacktargetiswirelesschanged']);
  stubGetter(HTMLMediaElement.prototype, 'remote', undefined);
  stubGetter(HTMLMediaElement.prototype, 'webkitCurrentPlaybackTargetIsWireless', false);
  stubGetter(HTMLVideoElement.prototype, 'webkitPresentationMode', 'inline');
  stubGetter(HTMLVideoElement.prototype, 'webkitDisplayingFullscreen', false);
  blockListeners((target) => target instanceof HTMLMediaElement, ['loadedmetadata', 'resize', 'emptied', 'loadeddata', 'seeked', 'pause', 'play', 'playing', 'ratechange']);
  blockListeners((target) => target instanceof TextTrackList, ['change', 'addtrack', 'removetrack']);
}

async function onePlayer(round: number): Promise<void> {
  const container = document.createElement('div');
  document.body.append(container);
  const overlay = document.createElement('akemisub-overlay') as AkemiSubOverlay;
  overlay.setAttribute('default-family', 'Lato');
  const video = document.createElement('video');
  video.muted = true;
  video.setAttribute('playsinline', '');
  video.style.cssText = 'width:320px;height:180px';
  const placeholder = document.createElement('track');
  placeholder.kind = 'subtitles';
  placeholder.label = 'Probe ASS';
  video.append(placeholder);
  overlay.append(video);
  overlay.fonts = [{ name: 'Lato', data: await lato() }];
  overlay.options = { createWorker: tracker.create, backend: 'canvas2d' };
  container.append(overlay);
  const hls = new Hls();
  hls.subtitleDisplay = false;
  await step(`round ${round}: attach, skipped so far: ${skippedText()}`);
  hls.loadSource(HLS_URL);
  hls.attachMedia(video);
  await loaded(video);
  await step(`round ${round}: loaded`);
  const url = URL.createObjectURL(new Blob([SYNC_SCRIPT]));
  overlay.src = url;
  overlay.type = 'ass';
  while (!overlay.subtitleEngine) await sleep(20);
  const engine = overlay.subtitleEngine;
  const track = [...video.textTracks].find((t) => t.label === 'Probe ASS');
  if (track) {
    track.mode = 'showing';
    engine.setNativeFallbackTrack(track);
  }
  await step(`round ${round}: engine ready, track ${track ? 'found' : 'missing'}`);
  await seekTo(video, 0.75);
  await settle(engine);
  await step(`round ${round}: ASS drawn, ${engine.stats().activeEvents} active`);
  await video.play().catch(() => {});
  await sleep(800);
  await step(`round ${round}: played to ${video.currentTime.toFixed(2)}`);
  overlay.src = undefined;
  hls.destroy();
  container.remove();
  await expect.poll(() => overlay.subtitleEngine, { timeout: 5000 }).toBeNull();
  releaseVideo(video);
  URL.revokeObjectURL(url);
  cleanup();
  await step(`round ${round}: torn down, skipped so far: ${skippedText()}`);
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

describe.runIf(mac && hlsSupported())('hls.js with the overlay and an ASS track', () => {
  it('three rounds in one page', { timeout: 180_000 }, run);
});
