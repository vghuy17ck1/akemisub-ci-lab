import { describe, it } from 'vitest';
import { ask, makeWorker, media, pageCanvas, sleep, start, step } from './r-common.ts';

async function guarded(name: string, run: () => Promise<void>): Promise<void> {
  await start(name);
  try {
    await run();
  } catch (error) {
    await step(`failed: ${String(error)}`);
    throw error;
  }
}

// 1: end a worker while no media has data, then attach a new stream
export function attach(name: string, source: 'hls' | 'mp4', kind: '2d' | 'webgl2' | 'none', end: boolean): void {
  describe('repro', () => {
    it(name, { timeout: 90_000 }, () =>
      guarded(name, async () => {
        const a = media(source);
        await a.loaded;
        await step('A loaded');
        const c = pageCanvas();
        const worker = makeWorker();
        await ask(worker, { type: 'init', kind, canvas: c.offscreen }, 'ready', [c.offscreen]);
        await a.video.play().catch(() => {});
        await sleep(800);
        a.detach();
        await step('A detached');
        await ask(worker, { type: 'destroy', lose: false }, 'destroyed');
        c.element.remove();
        await sleep(1000);
        if (end) {
          await step('end worker');
          worker.terminate();
        }
        await sleep(250);
        const b = media(source);
        await step('B attached');
        await b.loaded;
        await step('B loaded');
        await b.video.play().catch(() => {});
        await sleep(3000);
        await step('survived');
        b.detach();
      }),
    );
  });
}

// 2: one worker releases its context and takes a new canvas, four times
export function reuse(name: string, kind: '2d' | 'webgl2', lose: boolean, fresh: boolean, video: boolean): void {
  describe('repro', () => {
    it(name, { timeout: 150_000 }, () =>
      guarded(name, async () => {
        const v = video ? media('mp4') : undefined;
        await v?.loaded;
        await v?.video.play().catch(() => {});
        let worker = makeWorker();
        for (let i = 1; i <= 4; i++) {
          const c = pageCanvas();
          const from = performance.now();
          await step(`init ${i}`);
          await ask(worker, { type: 'init', kind, canvas: c.offscreen }, 'ready', [c.offscreen]);
          await step(`ready ${i} after ${Math.round(performance.now() - from)} ms`);
          await sleep(600);
          await ask(worker, { type: 'destroy', lose }, 'destroyed');
          await step(`destroyed ${i}`);
          c.element.remove();
          if (fresh) {
            await sleep(2000);
            worker.terminate();
            worker = makeWorker();
          }
        }
        await sleep(18_000);
        await step('end');
        worker.terminate();
        v?.detach();
      }),
    );
  });
}

// 3: workers that log a fresh string and are terminated at once (crashes only under WebDriver BiDi)
export function logEnd(name: string): void {
  const code = `for (let i = 0; i < 20; i++) console.debug('line ' + Math.random() + ' ' + i); self.postMessage(1);`;
  describe('repro', () => {
    it(name, { timeout: 110_000 }, () =>
      guarded(name, async () => {
        const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
        for (let i = 1; i <= 300; i++) {
          await new Promise<void>((resolve) => {
            const worker = new Worker(url);
            worker.onmessage = () => { worker.terminate(); resolve(); };
          });
          if (i % 25 === 0) await step(`${i} workers`);
        }
        await sleep(2000);
        await step('survived');
      }),
    );
  });
}
