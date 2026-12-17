// Helpers to compare what a GPU device drew with the CPU compositor, in a browser.

import {
  FrameCompositor,
  type FramePlan,
  type RenderCanvas,
  type RenderDevice,
} from '@akemisub/core';
import { server } from 'vitest/browser';
import { afterFrames } from './browser-engine.ts';

// Hardware blending rounds each layer where the CPU path truncates, so a stack of layers drifts by
// a few steps. Compared premultiplied, a wrong atlas position or a stale layer is off by far more.
const ALPHA_TOLERANCE = 4;
const PREMULTIPLIED_TOLERANCE = 5;

/** A canvas of this size. Browsers without OffscreenCanvas (WebKit here) get a page canvas. */
export function scratchCanvas(width: number, height: number): RenderCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** What the CPU compositor shows for the plan, as straight RGBA. */
export function straight(plan: FramePlan, width: number, height: number): Uint8ClampedArray {
  const compositor = new FrameCompositor(width, height);
  compositor.blend(plan);
  const out = new Uint8ClampedArray(width * height * 4);
  compositor.toStraight(out);
  return out;
}

// Chromium clears a WebGPU canvas after the task that drew it, so only WebKit waits: it shows
// drawImage the frame before the one just presented.
/** Reads what the device presented, as straight RGBA. */
export async function readBack(
  canvas: RenderCanvas,
  width: number,
  height: number,
): Promise<Uint8ClampedArray> {
  if (server.browser === 'webkit') await afterFrames();
  const copy = scratchCanvas(width, height);
  const ctx = copy.getContext('2d') as OffscreenCanvasRenderingContext2D;
  ctx.drawImage(canvas, 0, 0);
  return ctx.getImageData(0, 0, width, height).data;
}

/** Pixels that differ by more than the tolerance, and the largest differences found. */
export function compare(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
): { differing: number; alpha: number; color: number } {
  let differing = 0;
  let alpha = 0;
  let color = 0;
  for (let i = 0; i < a.length; i += 4) {
    const aa = a[i + 3] as number;
    const ba = b[i + 3] as number;
    let c = 0;
    for (let k = 0; k < 3; k++) {
      c = Math.max(
        c,
        Math.abs(((a[i + k] as number) * aa) / 255 - ((b[i + k] as number) * ba) / 255),
      );
    }
    const da = Math.abs(aa - ba);
    alpha = Math.max(alpha, da);
    color = Math.max(color, c);
    if (da > ALPHA_TOLERANCE || c > PREMULTIPLIED_TOLERANCE) differing++;
  }
  return { differing, alpha, color: Math.round(color * 10) / 10 };
}

/** Waits until the device says it can take another frame. */
export async function waitReady(device: RenderDevice): Promise<void> {
  const start = performance.now();
  while (device.ready && !device.ready()) {
    if (performance.now() - start > 5000) throw new Error('the GPU did not finish the frame');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
