// The GPU mask filters against the CPU ones (the M14 gate for fix_outline and the shadow shift).
// Every output byte must match.
import { Bitmap, BitmapFilter, type PlacedMask, WebGpuFilters } from '@akemisub/core';
import { describe, expect, it } from 'vitest';

function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeBitmap(
  w: number,
  h: number,
  left: number,
  top: number,
  rnd: () => number,
  mode: 'noise' | 'full' | 'sparse',
): Bitmap {
  const bm = new Bitmap(4);
  bm.ensure(w, h, true);
  bm.left = left;
  bm.top = top;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = Math.floor(rnd() * 256);
      if (mode === 'full') v = 255;
      else if (mode === 'sparse') v = rnd() < 0.2 ? 255 : 0;
      bm.buffer[y * bm.stride + x] = v;
    }
  }
  return bm;
}

function placed(bm: Bitmap): PlacedMask {
  const pixels = new Uint8Array(bm.w * bm.h);
  for (let y = 0; y < bm.h; y++) {
    pixels.set(bm.buffer.subarray(y * bm.stride, y * bm.stride + bm.w), y * bm.w);
  }
  return { pixels, w: bm.w, h: bm.h, left: bm.left, top: bm.top };
}

function firstDifference(got: Uint8Array, bm: Bitmap): string | null {
  for (let y = 0; y < bm.h; y++) {
    for (let x = 0; x < bm.w; x++) {
      const a = got[y * bm.w + x] as number;
      const b = bm.buffer[y * bm.stride + x] as number;
      if (a !== b) return `(${x},${y}) gpu ${a} cpu ${b}`;
    }
  }
  return null;
}

async function filters(): Promise<WebGpuFilters | null> {
  const api = (navigator as { gpu?: GPU }).gpu;
  const adapter = await api?.requestAdapter().catch(() => null);
  if (!adapter) return null;
  return new WebGpuFilters(await adapter.requestDevice());
}

describe('GPU mask filters against the CPU filters', () => {
  it('fix_outline matches every byte', async (ctx) => {
    const gpu = await filters();
    if (!gpu) {
      ctx.skip();
      return;
    }
    const rnd = random(11);
    const failures: string[] = [];
    let cases = 0;
    const modes = ['noise', 'full', 'sparse'] as const;
    for (let n = 0; n < 60; n++) {
      // fill and border of different sizes and places, with no overlap in some cases
      const g = makeBitmap(
        1 + Math.floor(rnd() * 70),
        1 + Math.floor(rnd() * 50),
        Math.floor(rnd() * 40) - 20,
        Math.floor(rnd() * 40) - 20,
        rnd,
        modes[n % 3] as 'noise',
      );
      const o = makeBitmap(
        1 + Math.floor(rnd() * 70),
        1 + Math.floor(rnd() * 50),
        Math.floor(rnd() * 60) - 30,
        Math.floor(rnd() * 60) - 30,
        rnd,
        modes[(n + 1) % 3] as 'noise',
      );
      const got = await gpu.fixOutline(placed(g), placed(o));
      BitmapFilter.fixOutline(g, o);
      const d = firstDifference(got, o);
      cases++;
      if (d) failures.push(`case ${n}: ${d}`);
    }
    expect(cases).toBe(60);
    expect(failures.slice(0, 5)).toEqual([]);
  }, 60000);

  it('the shadow shift matches every byte', async (ctx) => {
    const gpu = await filters();
    if (!gpu) {
      ctx.skip();
      return;
    }
    const rnd = random(23);
    const failures: string[] = [];
    const modes = ['noise', 'full', 'sparse'] as const;
    let cases = 0;
    const shifts: [number, number][] = [
      [0, 0],
      [1, 0],
      [0, 63],
      [32, 32],
      [63, 63],
      [17, 45],
    ];
    for (let n = 0; n < 60; n++) {
      // the fixed cases first, then random ones
      const [sx, sy] =
        shifts[n] ?? ([Math.floor(rnd() * 64), Math.floor(rnd() * 64)] as [number, number]);
      const bm = makeBitmap(
        1 + Math.floor(rnd() * 70),
        1 + Math.floor(rnd() * 50),
        0,
        0,
        rnd,
        modes[n % 3] as 'noise',
      );
      const input = placed(bm);
      const got = await gpu.shift(input, sx, sy);
      BitmapFilter.shiftBitmap(bm, sx, sy);
      const d = firstDifference(got, bm);
      cases++;
      if (d) failures.push(`case ${n} shift ${sx},${sy} size ${input.w}x${input.h}: ${d}`);
    }
    expect(cases).toBe(60);
    expect(failures.slice(0, 5)).toEqual([]);
  }, 60000);
});
