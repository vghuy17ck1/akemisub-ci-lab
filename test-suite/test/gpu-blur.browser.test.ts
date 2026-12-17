// The GPU blur against the CPU blur (the M14 gate for this step). Every output byte must match,
// for the Gaussian at many radii, in both axes, and for \be. Runs on the WebGPU adapter the
// browser gives, so it is a hardware result only where that adapter is hardware.
import { Bitmap, BitmapFilter, restoreBlur, WebGpuBlur } from '@akemisub/core';
import { describe, expect, it } from 'vitest';

function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

type Kind = 'noise' | 'blob' | 'full' | 'sparse';

function makeBitmap(w: number, h: number, kind: Kind, seed: number): Bitmap {
  const rnd = random(seed);
  const bm = new Bitmap(4);
  bm.ensure(w, h, true);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0;
      if (kind === 'noise') v = Math.floor(rnd() * 256);
      else if (kind === 'full') v = 255;
      else if (kind === 'sparse') v = rnd() < 0.03 ? 255 : 0;
      else {
        // a soft ellipse like an outline edge
        const dx = (x - w / 2) / (w / 2);
        const dy = (y - h / 2) / (h / 2);
        v = Math.max(0, Math.min(255, Math.round((1 - Math.hypot(dx, dy)) * 600)));
      }
      bm.buffer[y * bm.stride + x] = v;
    }
  }
  return bm;
}

async function gpu(): Promise<WebGpuBlur | null> {
  const api = (navigator as { gpu?: GPU }).gpu;
  const adapter = await api?.requestAdapter().catch(() => null);
  if (!adapter) return null;
  return new WebGpuBlur(await adapter.requestDevice());
}

interface Mismatch {
  case: string;
  detail: string;
}

async function compare(
  blur: WebGpuBlur,
  bm: Bitmap,
  r2x: number,
  r2y: number,
  be: number,
  label: string,
  filter: BitmapFilter,
): Promise<Mismatch | null> {
  const input = bm.buffer.slice();
  const got = await blur.blur(input, bm.w, bm.h, bm.stride, r2x, r2y, be);
  const left = bm.left;
  const top = bm.top;
  filter.synthBlur(bm, be, r2x, r2y);
  if (got.w !== bm.w || got.h !== bm.h) {
    return { case: label, detail: `size ${got.w}x${got.h} against ${bm.w}x${bm.h}` };
  }
  if (r2x > 0.001 || r2y > 0.001) {
    if (left - got.growX !== bm.left || top - got.growY !== bm.top) {
      return { case: label, detail: 'origin differs' };
    }
  }
  let bad = 0;
  let first = '';
  for (let y = 0; y < bm.h; y++) {
    for (let x = 0; x < bm.w; x++) {
      const a = got.pixels[y * got.w + x] as number;
      const b = bm.buffer[y * bm.stride + x] as number;
      if (a !== b) {
        if (bad === 0) first = `(${x},${y}) gpu ${a} cpu ${b}`;
        bad++;
      }
    }
  }
  return bad ? { case: label, detail: `${bad} bytes differ, first ${first}` } : null;
}

describe('GPU blur against the CPU blur', () => {
  it('matches every byte for the Gaussian and \be', async (ctx) => {
    const blur = await gpu();
    if (!blur) {
      ctx.skip();
      return;
    }
    const filter = new BitmapFilter();
    const failures: Mismatch[] = [];
    let cases = 0;
    const shapes: [number, number, Kind][] = [
      [1, 1, 'full'],
      [3, 5, 'noise'],
      [17, 9, 'blob'],
      [40, 33, 'noise'],
      [64, 40, 'blob'],
      [120, 50, 'sparse'],
      [200, 60, 'full'],
    ];
    // quantized blur indexes from the smallest to \blur100 and beyond, like the spike
    const qs = [1, 2, 5, 12, 30, 60, 90, 120, 160, 200, 250, 300, 332, 400, 500];
    let seed = 1;
    for (const [w, h, kind] of shapes) {
      for (const q of qs) {
        const r2 = restoreBlur(q);
        const r2y = q % 3 === 0 ? restoreBlur(q + 37) : r2;
        const bm = makeBitmap(w, h, kind, seed++);
        const m = await compare(blur, bm, r2, r2y, 0, `${w}x${h} ${kind} q${q}`, filter);
        cases++;
        if (m) failures.push(m);
      }
      for (const be of [1, 2, 3, 5]) {
        const bm = makeBitmap(w, h, kind, seed++);
        const m = await compare(blur, bm, 0, 0, be, `${w}x${h} ${kind} be${be}`, filter);
        cases++;
        if (m) failures.push(m);
      }
      const bm = makeBitmap(w, h, kind, seed++);
      const both = await compare(
        blur,
        bm,
        restoreBlur(150),
        restoreBlur(150),
        2,
        `${w}x${h} ${kind} blur+be`,
        filter,
      );
      cases++;
      if (both) failures.push(both);
    }
    expect(cases).toBeGreaterThan(100);
    expect(failures.slice(0, 5)).toEqual([]);
  }, 120000);
});
