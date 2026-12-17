// HarfBuzz WASM loads inside a module worker, with the wasm URL passed in from the page (M05).
import { expect, it } from 'vitest';

it('loads the shaper and its WASM in a worker', async () => {
  const worker = new Worker(new URL('./shaper-worker.worker.ts', import.meta.url), {
    type: 'module',
  });
  try {
    const reply = await new Promise<{ id?: string; scripts?: number; error?: string }>(
      (resolve, reject) => {
        worker.addEventListener('message', (event) => resolve(event.data));
        worker.addEventListener('error', (event) => reject(new Error(event.message)));
        const wasm = new URL('../../packages/shaper-harfbuzz/dist/harfbuzz.wasm', import.meta.url);
        worker.postMessage({ wasm: wasm.href });
      },
    );
    expect(reply.error).toBeUndefined();
    expect(reply.id).toBeTruthy();
    expect(reply.scripts).toBeGreaterThan(0);
  } finally {
    worker.terminate();
  }
});
