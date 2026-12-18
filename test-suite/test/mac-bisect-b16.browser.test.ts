// Lab only, for the probe-vjs branch. Variant b16, a cut of B (no cue hiding at all: both hide attributes and every cue sheet or style are dropped). B is: a plain <video> with plain hls.js, wrapped by an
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
  await commands.writeFile('test-suite/results/mac-bisect-b16.txt', trace);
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


const counts = new Map<string, number>();
const note = (key: string): void => {
  counts.set(key, (counts.get(key) ?? 0) + 1);
};
const countsText = (): string =>
  [...counts].map(([key, n]) => `${key} x${n}`).join(', ') || 'nothing yet';

const mac = /macos/.test(String(import.meta.env['VITE_LAB_LABEL']));

if (mac) {
  const sheetsOf = (proto: object): void => {
    const original = Object.getOwnPropertyDescriptor(proto, 'adoptedStyleSheets');
    if (!original?.set || !original.get) {
      counts.set('no adoptedStyleSheets setter on this prototype', 1);
      return;
    }
    const { get, set } = original;
    Object.defineProperty(proto, 'adoptedStyleSheets', {
      configurable: true,
      get() {
        return get.call(this);
      },
      set(sheets: CSSStyleSheet[]) {
        const kept = sheets.filter((sheet) => {
          const text = [...sheet.cssRules].map((rule) => rule.cssText).join('');
          const cue = text.includes('::cue') || text.includes('text-track-container');
          if (cue) note('::cue sheet dropped');
          return !cue;
        });
        set.call(this, kept);
      },
    });
  };
  const append = Element.prototype.append;
  Element.prototype.append = function (this: Element, ...nodes: (Node | string)[]): void {
    const kept = nodes.filter((n) => {
      const drop = n instanceof HTMLStyleElement && /::cue|text-track-container/.test(n.textContent ?? '');
      if (drop) note('cue <style> dropped');
      return !drop;
    });
    append.apply(this, kept);
  };
  sheetsOf(Document.prototype);
  sheetsOf(ShadowRoot.prototype);
  const setAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (this: Element, name: string, value: string): void {
    if (
      this instanceof HTMLVideoElement &&
      (name === 'data-akemisub-cues' || name === 'data-akemisub-native-hidden')
    ) {
      note(`${name} skipped`);
      return;
    }
    setAttribute.call(this, name, value);
  };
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
  await step(`round ${round}: attach, counted so far: ${countsText()}`);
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
  await step(`round ${round}: torn down, counted so far: ${countsText()}`);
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
