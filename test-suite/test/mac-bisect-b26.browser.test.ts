// Lab only, for the probe-vjs branch. Variant b26: no engine. The test's own requestAnimationFrame
// loop reads video.currentTime and video.paused on every frame, across hls.destroy() and the release,
// while plain hls.js players run, three rounds in one page.
import Hls from 'hls.js';
import { describe, it } from 'vitest';
import { commands } from 'vitest/browser';
import { HLS_URL, hlsSupported } from '../src/stream-players.ts';
import { releaseVideo } from '../src/video-fixture.ts';

const start = performance.now();
let trace = '';

async function step(text: string): Promise<void> {
  trace += `${Math.round(performance.now() - start)} ms ${text}\n`;
  await commands.writeFile('test-suite/results/mac-bisect-b26.txt', trace);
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

let watched: HTMLVideoElement | null = null;
let frames = 0;
let reads = 0;
let looping = true;

function loop(): void {
  if (!looping) return;
  frames++;
  if (watched !== null) {
    // the values are used, so the reads are not dropped
    if (watched.currentTime >= 0 && !watched.paused) reads += 2;
    else reads += 2;
  }
  requestAnimationFrame(loop);
}

async function onePlayer(round: number): Promise<void> {
  const video = document.createElement('video');
  video.muted = true;
  video.setAttribute('playsinline', '');
  video.style.cssText = 'width:320px;height:180px';
  document.body.append(video);
  watched = video;
  const hls = new Hls();
  hls.subtitleDisplay = false;
  await step(`round ${round}: attach, loop frames ${frames}, reads ${reads}`);
  hls.loadSource(HLS_URL);
  hls.attachMedia(video);
  await loaded(video);
  await step(`round ${round}: loaded`);
  await video.play().catch(() => {});
  await sleep(800);
  await step(`round ${round}: played to ${video.currentTime.toFixed(2)}, loop frames ${frames}, reads ${reads}`);
  hls.destroy();
  releaseVideo(video);
  video.remove();
  await sleep(100);
  await step(`round ${round}: torn down, loop frames ${frames}, reads ${reads}, still reading the removed video: ${watched === video}`);
}

async function run(): Promise<void> {
  requestAnimationFrame(loop);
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
    looping = false;
  }
}

describe.runIf(mac && hlsSupported())('b26', () => {
  it('three rounds in one page', { timeout: 180_000 }, run);
});
