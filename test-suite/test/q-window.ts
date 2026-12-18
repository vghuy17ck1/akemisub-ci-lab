// Lab only. How soon after a worker that held a canvas ends may a new stream attach? Each step is
// written out before it happens, with the wall-clock time, as a kill ends the page.
import { type BackendType, endIdleWorkers, SubtitleEngine } from '@akemisub/core';
import Hls from 'hls.js';
import { describe, it } from 'vitest';
import { commands } from 'vitest/browser';
import { HLS_URL, hlsSupported } from '../src/stream-players.ts';
import { lato, releaseVideo, SYNC_SCRIPT, supported } from '../src/video-fixture.ts';

type Backend = BackendType | 'auto';

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const lines: string[] = [];
let file = '';

async function step(text: string): Promise<void> {
  lines.push(`${new Date().toISOString()}  ${text}`);
  await commands.writeFile(file, `${lines.join('\n')}\n`);
}

// A player as the dying-order test makes it: the engine's container stays out of the page
function stream() {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:relative;width:320px;height:180px';
  document.body.append(wrap);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.style.cssText = 'width:320px;height:180px';
  wrap.append(video);
  const hls = new Hls();
  hls.subtitleDisplay = false;
  const loaded = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no loadeddata in 20 s')), 20_000);
    video.addEventListener(
      'loadeddata',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
  hls.loadSource(HLS_URL);
  hls.attachMedia(video);
  const detach = (): void => {
    hls.destroy();
    wrap.remove();
    releaseVideo(video);
  };
  return { video, loaded, detach };
}

// Video A with an engine, then the stream detaches and the engine is destroyed: its worker waits
async function destroyedEngine(backend: Backend): Promise<void> {
  const a = stream();
  await a.loaded;
  await step('A loaded');
  const container = document.createElement('div');
  container.style.cssText = 'position:absolute;inset:0;width:320px;height:180px';
  const engine = await SubtitleEngine.create({
    video: a.video,
    container,
    ...(backend !== 'auto' && { backend }),
    defaultFamily: 'Lato',
  });
  await engine.setFonts({ fonts: [{ name: 'Lato', data: await lato() }] });
  await engine.select(await engine.load({ text: SYNC_SCRIPT }));
  await a.video.play().catch(() => {});
  await sleep(800);
  await step(`engine on A: ${engine.stats().backend}`);
  a.detach();
  await step('A detached');
  const from = performance.now();
  await engine.destroy();
  await step(`engine destroyed in ${Math.round(performance.now() - from)} ms`);
  await sleep(1000);
}

async function playThree(next: ReturnType<typeof stream>, name: string): Promise<void> {
  await next.loaded;
  await step(`${name} loaded`);
  await next.video.play().catch(() => {});
  await sleep(3000);
  await step('survived');
  next.detach();
}

// end the worker, wait `d`, attach B
async function forward(backend: Backend, d: number): Promise<void> {
  await destroyedEngine(backend);
  await step('end worker');
  endIdleWorkers();
  if (d > 0) await sleep(d);
  const b = stream();
  await step('B attached');
  await playThree(b, 'B');
}

// attach B, end the worker at its loadeddata, wait `d`, detach B and attach C
async function reverse(backend: Backend, d: number): Promise<void> {
  await destroyedEngine(backend);
  const b = stream();
  await step('B attached');
  await b.loaded;
  await step('B loaded, end worker');
  endIdleWorkers();
  await b.video.play().catch(() => {});
  await sleep(d);
  b.detach();
  const c = stream();
  await step('B detached, C attached');
  await playThree(c, 'C');
}

export function probe(name: string, mode: 'forward' | 'reverse', backend: Backend, d: number): void {
  describe.runIf(supported && hlsSupported())('end of a worker before an attach', () => {
    it(name, { timeout: 60_000 }, async () => {
      file = `test-suite/results/${name}.txt`;
      await step(`start ${mode} ${backend} d=${d}`);
      try {
        await (mode === 'forward' ? forward : reverse)(backend, d);
      } catch (error) {
        await step(`failed: ${String(error)}`);
        throw error;
      }
    });
  });
}
