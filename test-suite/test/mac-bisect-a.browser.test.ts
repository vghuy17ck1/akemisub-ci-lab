// Lab only, for the probe-vjs branch. Variant A: a Video.js player with <hlsjs-video> and nothing of
// AkemiSub, five rounds in one page. Mount, wait for loadeddata, play 0.8 s, remove the player.
import '@videojs/html/video/player';
import '@videojs/html/video/skin';
import '@videojs/html/media/hlsjs-video';
import { describe, it } from 'vitest';
import { commands } from 'vitest/browser';
import { HLS_URL, hlsSupported } from '../src/stream-players.ts';
import { releaseVideo } from '../src/video-fixture.ts';

const start = performance.now();
let trace = '';

async function step(text: string): Promise<void> {
  trace += `${Math.round(performance.now() - start)} ms ${text}\n`;
  await commands.writeFile('test-suite/results/mac-bisect-a.txt', trace);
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

async function onePlayer(round: number): Promise<void> {
  const host = document.createElement('div');
  document.body.append(host);
  host.innerHTML = `<video-player><video-skin style="display:block;width:320px;height:180px">
    <hlsjs-video src="${HLS_URL}" muted playsinline></hlsjs-video>
  </video-skin></video-player>`;
  const media = host.querySelector('hlsjs-video') as unknown as { target: HTMLVideoElement };
  await step(`round ${round}: mounted`);
  while (!media.target) await sleep(20);
  const video = media.target;
  await loaded(video);
  await step(`round ${round}: loaded`);
  await video.play().catch(() => {});
  await sleep(800);
  await step(`round ${round}: played to ${video.currentTime.toFixed(2)}`);
  host.remove();
  await step(`round ${round}: player removed`);
  await sleep(100);
  releaseVideo(video);
  await step(`round ${round}: video released`);
}

async function run(): Promise<void> {
  for (let round = 1; round <= 5; round++) {
    try {
      await onePlayer(round);
    } catch (error) {
      await step(`round ${round}: error ${String(error)}`);
      throw error;
    }
  }
  await step('end');
}

describe.runIf(mac && hlsSupported())('Video.js hls.js adapter alone', () => {
  it('five rounds in one page', { timeout: 180_000 }, run);
});
