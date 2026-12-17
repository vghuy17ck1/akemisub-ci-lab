// The kernels rebuild their views when `ints.length === 0`, so growing the memory must leave an old
// view with length 0 in every browser, and the fill kernel must draw the same bytes afterwards.
import { AssOutline, Bitmap, outlineToBitmap, parseAssDrawing, Rasterizer } from '@akemisub/core';
import { describe, expect, it } from 'vitest';
import { createKernels, wasmAssBytes } from '../../packages/wasm-ass/dist/index.js';

describe('memory growth', () => {
  it('detaches the old views of a grown memory', () => {
    const memory = new WebAssembly.Memory({ initial: 1, maximum: 4 });
    const view = new Int32Array(memory.buffer);
    expect(view.length).toBeGreaterThan(0);
    memory.grow(1);
    expect(view.length).toBe(0);
    expect(new Int32Array(memory.buffer).length).toBeGreaterThan(0);
  });

  it('draws the same bitmap after the module memory grew', async () => {
    const kernels = await createKernels(wasmAssBytes());
    const draw = (): Uint8Array => {
      const outline = new AssOutline();
      parseAssDrawing('m 0 0 l 90 0 90 70 0 70', outline, { xMin: 0, yMin: 0, xMax: 0, yMax: 0 });
      const bm = new Bitmap();
      const tiles = kernels.fillKernel(4);
      expect(
        outlineToBitmap(new Rasterizer(4, undefined, tiles), bm, outline, new AssOutline()),
      ).toBe(true);
      return bm.buffer.slice();
    };
    const before = draw();
    (kernels as unknown as { memory: WebAssembly.Memory }).memory.grow(2);
    expect(draw()).toEqual(before);
  });
});
