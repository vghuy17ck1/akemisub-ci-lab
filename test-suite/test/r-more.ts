// Lab only: controls for the GPU process hang, and other shapes of the log-and-end crash.
import { describe, it } from 'vitest';
import { sleep, start, step } from './r-common.ts';

const GL = `
let n = 0;
const paint = (gl) => { n++; gl.clearColor((n % 10) / 10, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); };
let last = performance.now();
setInterval(() => {
  const now = performance.now();
  if (now - last > 2000) self.postMessage({ gap: Math.round(now - last) });
  last = now;
}, 100);
self.onmessage = (e) => {
  const { mode, canvas } = e.data;
  const target = canvas ?? new OffscreenCanvas(320, 180);
  const c = target.getContext(mode === '2d' ? '2d' : 'webgl2');
  if (mode === 'loop' || mode === 'own') setInterval(() => paint(c), 16);
  if (mode === 'raf') { const tick = () => { paint(c); requestAnimationFrame(tick); }; requestAnimationFrame(tick); }
  if (mode === 'once') paint(c);
  if (mode === '2d') setInterval(() => c.fillRect(n++ % 300, 10, 20, 20), 16);
  self.postMessage({ ready: true });
};
`;

export type Mode = 'loop' | 'once' | 'idle' | 'own' | 'raf' | '2d' | 'page';

export function hang(name: string, mode: Mode): void {
  describe('repro', () => {
    it(name, { timeout: 90_000 }, async () => {
      await start(name);
      const element = document.createElement('canvas');
      element.width = 320;
      element.height = 180;
      document.body.append(element);
      if (mode === 'page') {
        const gl = element.getContext('webgl2') as WebGL2RenderingContext;
        let n = 0;
        setInterval(() => {
          n++;
          gl.clearColor((n % 10) / 10, 0, 0, 1);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }, 16);
        await step('ready');
      } else {
        const worker = new Worker(URL.createObjectURL(new Blob([GL], { type: 'text/javascript' })));
        await new Promise<void>((resolve) => {
          worker.onmessage = (e) => {
            if (e.data.ready) resolve();
            if (e.data.gap) void step(`worker timer gap ${e.data.gap} ms`);
          };
          if (mode === 'own') worker.postMessage({ mode });
          else {
            const canvas = element.transferControlToOffscreen();
            worker.postMessage({ mode, canvas }, [canvas]);
          }
        });
        await step('ready');
      }
      await sleep(35_000);
      await step('end');
    });
  });
}

// the worker keeps logging and is ended in the middle of it, or closes itself right after logging
export function logMore(name: string, shape: 'busy' | 'close'): void {
  const code =
    shape === 'busy'
      ? `self.postMessage(1); const tick = () => { for (let i = 0; i < 50; i++) console.debug('line ' + Math.random()); setTimeout(tick, 0); }; tick();`
      : `for (let i = 0; i < 50; i++) console.debug('line ' + Math.random()); self.postMessage(1); self.close();`;
  describe('repro', () => {
    it(name, { timeout: 110_000 }, async () => {
      await start(name);
      const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
      for (let i = 1; i <= 200; i++) {
        await new Promise<void>((resolve) => {
          const worker = new Worker(url);
          worker.onmessage = () => {
            setTimeout(() => {
              worker.terminate();
              resolve();
            }, Math.random() * 20);
          };
        });
        if (i % 25 === 0) await step(`${i} workers`);
      }
      await sleep(2000);
      await step('survived');
    });
  });
}
