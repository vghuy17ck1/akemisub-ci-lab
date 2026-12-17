// Lab only, for the probe-vjs branch: plain hls.js players one after another in one page, with no
// engine and no Video.js, to see if WebKit ends the page at the third player on its own.
import Hls from 'hls.js';
import { describe, it } from 'vitest';
import { commands } from 'vitest/browser';
import { HLS_URL, hlsSupported } from '../src/stream-players.ts';

const start = performance.now();
let trace = '';

async function step(text: string): Promise<void> {
  const line = `${Math.round(performance.now() - start)} ms ${text}`;
  console.log(`HLSPROBE ${line}`);
  trace += `${line}\n`;
  await commands.writeFile('test-suite/results/hls-alone-probe.txt', trace);
}

async function onePlayer(round: number, release: boolean): Promise<void> {
  const video = document.createElement('video');
  video.muted = true;
  video.style.cssText = 'width:320px;height:180px';
  document.body.append(video);
  const hls = new Hls();
  hls.subtitleDisplay = false;
  const loaded = new Promise<void>((resolve, reject) => {
    video.addEventListener('loadeddata', () => resolve(), { once: true });
    video.addEventListener('error', () => reject(new Error('the stream did not load')), { once: true });
  });
  await step(`round ${round}: attach`);
  hls.loadSource(HLS_URL);
  hls.attachMedia(video);
  await loaded;
  await step(`round ${round}: loaded`);
  await video.play().catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 800));
  await step(`round ${round}: played to ${video.currentTime.toFixed(2)}`);
  hls.destroy();
  if (release) {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
  video.remove();
  await step(`round ${round}: torn down`);
}

const mac = /macos/.test(String(import.meta.env['VITE_LAB_LABEL']));

describe.runIf(mac && hlsSupported())('hls.js alone', () => {
  it('plays five players one after another, each released', { timeout: 120_000 }, async () => {
    for (let round = 1; round <= 5; round++) await onePlayer(round, true);
    await step('end');
  });
});
