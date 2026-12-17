// Lab only, for the probe-vjs branch. Variant b13: an engine is alive on another, detached <video> with no source while plain hls.js players run, three rounds in one page.
import type { SubtitleEngine } from '@akemisub/core';
import Hls from 'hls.js';
import { describe, it } from 'vitest';
import { commands } from 'vitest/browser';
import { HLS_URL, hlsSupported } from '../src/stream-players.ts';
import { cleanup, releaseVideo, SYNC_SCRIPT, startEngine } from '../src/video-fixture.ts';

const start = performance.now();
let trace = '';

async function step(text: string): Promise<void> {
  trace += `${Math.round(performance.now() - start)} ms ${text}\n`;
  await commands.writeFile('test-suite/results/mac-bisect-b13.txt', trace);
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

let engine: SubtitleEngine | null = null;

async function holdContext(): Promise<void> {
  const container = document.createElement('div');
  container.style.cssText = 'position:relative;width:320px;height:180px';
  document.body.append(container);
  // not in the page, and it never gets a source
  const other = document.createElement('video');
  engine = await startEngine(other, container, SYNC_SCRIPT);
  await step('engine alive on a detached video');
}

async function release(): Promise<void> {
  await engine?.destroy();
  cleanup();
}

async function onePlayer(round: number): Promise<void> {
  const video = document.createElement('video');
  video.muted = true;
  video.setAttribute('playsinline', '');
  video.style.cssText = 'width:320px;height:180px';
  document.body.append(video);
  const hls = new Hls();
  hls.subtitleDisplay = false;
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
  await step(`round ${round}: torn down`);
}

async function run(): Promise<void> {
  await holdContext();
  for (let round = 1; round <= 3; round++) {
    try {
      await onePlayer(round);
    } catch (error) {
      await step(`round ${round}: error ${String(error)}`);
      throw error;
    }
  }
  await step('end');
  await release();
}

describe.runIf(mac && hlsSupported())('hls.js rounds beside an engine on another video', () => {
  it('three rounds in one page', { timeout: 180_000 }, run);
});
