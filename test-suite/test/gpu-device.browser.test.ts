// The GPU devices on their own, drawing many frames of masks that come back, split, leave the
// frame and force the atlas to grow and clear layers. Each frame is compared with the CPU
// compositor, so a wrong atlas position or a stale layer shows as a differing pixel.
import {
  createWebGpuDevice,
  FrameCompositor,
  FramePlan,
  type GpuAtlasOptions,
  type RenderDevice,
  WebGl1Device,
  WebGl2Device,
} from '@akemisub/core';
import { describe, expect, it } from 'vitest';
import {
  compare,
  straight as cpuPixels,
  readBack as readCanvas,
  waitReady,
} from '../src/gpu-compare.ts';
import { labFrameProbe } from '../src/lab-probe.ts';

const WIDTH = 480;
const HEIGHT = 270;
const FRAMES = 14;

// small layers and few of them, so a frame of 25 masks has to grow the atlas and clear layers
// (WebGPU takes pageSize as bytes of a page, at least 64 KB)
const SMALL_ATLAS = { pageSize: 256, maxPages: 3 };

function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface Mask {
  id: number;
  w: number;
  h: number;
  // bytes from row to row of `pixels`, which the padding after each row fills with 0xaa
  stride: number;
  pixels: Uint8Array;
}

type MaskKind = 'normal' | 'wide' | 'odd' | 'huge';

// `wide` masks are 130 to 330 pixels across, `odd` ones 1 to 127 with rows padded by a few bytes,
// `huge` ones are over a 64 KB page, so they are drawn from scratch space
function makeMasks(kind: MaskKind = 'normal'): Mask[] {
  const rnd = random(7);
  return Array.from({ length: 40 }, (_, k) => {
    let w = 30 + Math.floor(rnd() * 80);
    let h = 30 + Math.floor(rnd() * 80);
    if (kind === 'wide') {
      w = 130 + Math.floor(rnd() * 200);
      h = 20 + Math.floor(rnd() * 50);
    } else if (kind === 'odd') {
      w = 1 + Math.floor(rnd() * 127);
      h = 1 + Math.floor(rnd() * 60);
    } else if (kind === 'huge') {
      w = 300 + Math.floor(rnd() * 60);
      h = 230 + Math.floor(rnd() * 40);
    }
    const stride = kind === 'odd' ? w + (k % 5) : w;
    const pixels = new Uint8Array(stride * h).fill(0xaa);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) pixels[y * stride + x] = (x * 7 + y * 3 + k * 29) & 255;
    }
    return { id: k + 1, w, h, stride, pixels };
  });
}

// Frame n shows a mix of masks seen before and new ones, with splits, cuts and scratch images
// `most` limits the masks of a frame: big masks that overlap many times blend with rounding errors
function makePlan(masks: readonly Mask[], frame: number, most = 25): FramePlan {
  const rnd = random(100 + frame);
  const plan = new FramePlan();
  // the first frames show few masks, so the atlas has to grow later with these still in it
  const shown = Math.min(most, frame < 3 ? 4 : 14 + Math.floor(rnd() * 12));
  for (let n = 0; n < shown; n++) {
    const m = (n < 4 ? masks[n] : masks[Math.floor(rnd() * masks.length)]) as Mask;
    const x = Math.floor(rnd() * (WIDTH + 60)) - 60;
    const y = Math.floor(rnd() * (HEIGHT + 60)) - 60;
    const color = (Math.floor(rnd() * 0xffffff) << 8) | Math.floor(rnd() * 160);
    if (rnd() < 0.3) {
      // two images from one mask, like a karaoke split
      const cut = 5 + Math.floor(rnd() * (m.w - 10));
      plan.add(m.pixels, 0, m.stride, cut, m.h, x, y, color >>> 0, m.id, m.w, m.h);
      plan.add(
        m.pixels,
        cut,
        m.stride,
        m.w - cut,
        m.h,
        x + cut,
        y,
        (color ^ 0x00ff00ff) >>> 0,
        m.id,
        m.w,
        m.h,
      );
    } else {
      plan.add(m.pixels, 0, m.stride, m.w, m.h, x, y, color >>> 0, m.id, m.w, m.h);
    }
    if (rnd() < 0.2) {
      // pixels of one frame, like a vector clip result
      const w = 20 + Math.floor(rnd() * 60);
      const h = 10 + Math.floor(rnd() * 40);
      const bytes = new Uint8Array(w * h).fill(180);
      plan.add(bytes, 0, w, w, h, Math.floor(rnd() * 400), Math.floor(rnd() * 200), 0xff8000a0);
    }
  }
  return plan;
}

// ready() is false right after a frame and true once the GPU has finished it
async function expectBusyThenReady(device: RenderDevice, plan: FramePlan): Promise<void> {
  device.present(plan);
  // devices without a way to tell leave `ready` out
  if (!device.ready) return;
  await waitReady(device);
  expect(device.ready()).toBe(true);
}

async function run(
  device: RenderDevice,
  canvas: OffscreenCanvas,
  masks = makeMasks(),
  most = 25,
): Promise<void> {
  device.resize(WIDTH, HEIGHT);
  let previous: Uint8ClampedArray | undefined;
  for (let frame = 0; frame < FRAMES; frame++) {
    const plan = makePlan(masks, frame, most);
    const expected = cpuPixels(plan, WIDTH, HEIGHT);
    await waitReady(device);
    device.present(plan);
    const actual = await readCanvas(canvas, WIDTH, HEIGHT);
    await labFrameProbe(frame, WIDTH, HEIGHT, actual, expected, previous);
    previous = expected;
    const result = compare(actual, expected);
    expect(result.differing, `frame ${frame}: ${JSON.stringify(result)}`).toBe(0);
  }
}

// WebKit on Windows has no OffscreenCanvas
describe.skipIf(typeof OffscreenCanvas === 'undefined')(
  'GPU devices against the CPU compositor',
  () => {
    it('WebGL2 draws every frame right while the atlas grows and clears layers', async () => {
      const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
      const device = new WebGl2Device(canvas, SMALL_ATLAS);
      try {
        await run(device, canvas);
        await expectBusyThenReady(device, makePlan(makeMasks(), 5));
        const stats = device.atlasStats;
        expect(stats.hits).toBeGreaterThan(0);
        expect(stats.evictions).toBeGreaterThan(0);
      } finally {
        device.destroy();
      }
    });

    it('WebGL2 draws every frame right while chunks of several layers grow', async () => {
      const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
      // 32 layers in chunks of 4, and layers small enough that the masks need many of them
      const device = new WebGl2Device(canvas, { pageSize: 128, maxPages: 30 });
      try {
        await run(device, canvas);
        expect(device.atlasStats.hits).toBeGreaterThan(0);
        expect(device.atlasStats.evictions).toBe(0);
      } finally {
        device.destroy();
      }
    });

    it('WebGL2 with the default atlas', async () => {
      const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
      const device = new WebGl2Device(canvas);
      try {
        await run(device, canvas);
        expect(device.atlasStats.hits).toBeGreaterThan(0);
        expect(device.atlasStats.evictions).toBe(0);
      } finally {
        device.destroy();
      }
    });

    it('WebGL1 draws every frame right', async () => {
      const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
      const device = new WebGl1Device(canvas);
      try {
        await run(device, canvas);
      } finally {
        device.destroy();
      }
    });

    it('WebGPU draws every frame right while the atlas grows and clears layers', async (ctx) => {
      const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
      if (!(await gpu?.requestAdapter().catch(() => null))) {
        ctx.skip();
        return;
      }
      const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
      const device = await createWebGpuDevice(canvas, SMALL_ATLAS);
      try {
        await expect(device.whenWarm()).resolves.toBeUndefined();
        await run(device, canvas);
        expect(device.atlasStats.hits).toBeGreaterThan(0);
        expect(device.atlasStats.evictions).toBeGreaterThan(0);
      } finally {
        device.destroy();
      }
    });
    it('WebGPU draws odd widths and padded rows, with an atlas that clears pages', async (ctx) => {
      const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
      if (!(await gpu?.requestAdapter().catch(() => null))) {
        ctx.skip();
        return;
      }
      const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
      const device = await createWebGpuDevice(canvas, SMALL_ATLAS);
      try {
        await run(device, canvas, makeMasks('odd'));
        expect(device.atlasStats.hits).toBeGreaterThan(0);
      } finally {
        device.destroy();
      }
    });

    it('WebGPU draws masks larger than a page from scratch space', async (ctx) => {
      const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
      if (!(await gpu?.requestAdapter().catch(() => null))) {
        ctx.skip();
        return;
      }
      const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
      const device = await createWebGpuDevice(canvas, SMALL_ATLAS);
      try {
        await run(device, canvas, makeMasks('huge'), 3);
        // none of them stays between frames
        expect(device.atlasStats.placed).toBe(0);
      } finally {
        device.destroy();
      }
    });

    it('WebGPU draws masks of every kind with the default atlas', async (ctx) => {
      const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
      if (!(await gpu?.requestAdapter().catch(() => null))) {
        ctx.skip();
        return;
      }
      for (const kind of ['normal', 'odd', 'huge'] as const) {
        const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
        const device = await createWebGpuDevice(canvas);
        try {
          await run(device, canvas, makeMasks(kind), kind === 'huge' ? 3 : 25);
        } finally {
          device.destroy();
        }
      }
    });

    it('WebGPU draws masks wide enough to be staged, split, with an atlas that clears layers', async (ctx) => {
      const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
      if (!(await gpu?.requestAdapter().catch(() => null))) {
        ctx.skip();
        return;
      }
      const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
      const device = await createWebGpuDevice(canvas, { pageSize: 512, maxPages: 1 });
      try {
        await run(device, canvas, makeMasks('wide'));
        expect(device.atlasStats.hits).toBeGreaterThan(0);
        expect(device.atlasStats.evictions).toBeGreaterThan(0);
      } finally {
        device.destroy();
      }
    });

    it('WebGPU draws wide masks with the default atlas, as WebGL2 does', async (ctx) => {
      const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
      if (!(await gpu?.requestAdapter().catch(() => null))) {
        ctx.skip();
        return;
      }
      const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
      const device = await createWebGpuDevice(canvas);
      try {
        await run(device, canvas, makeMasks('wide'));
      } finally {
        device.destroy();
      }
    });
    // the staging buffers: a ring that is out, a batch bigger than one buffer, many batches
    async function stagingRun(
      ctx: { skip(): void },
      limits: Partial<GpuAtlasOptions>,
      uploads: { slots?: number; startBytes?: number; maxBytes?: number },
      kinds: ('normal' | 'odd' | 'wide' | 'huge')[],
    ) {
      const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
      if (!(await gpu?.requestAdapter().catch(() => null))) {
        ctx.skip();
        return null;
      }
      const total = { ringAdds: 0, fallbackAdds: 0, writes: 0, stagingBytes: 0 };
      // a device per kind, as the mask ids repeat
      for (const kind of kinds) {
        const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
        const device = await createWebGpuDevice(canvas, limits, undefined, undefined, uploads);
        try {
          await run(device, canvas, makeMasks(kind), kind === 'huge' ? 3 : 25);
          const s = device.uploadStats;
          total.ringAdds += s.ringAdds;
          total.fallbackAdds += s.fallbackAdds;
          total.writes += s.writes;
          total.stagingBytes = Math.max(total.stagingBytes, s.stagingBytes);
        } finally {
          device.destroy();
        }
      }
      return total;
    }

    it('WebGPU sends masks through the staging ring and rarely falls back', async (ctx) => {
      const stats = await stagingRun(ctx, {}, {}, ['normal', 'odd']);
      if (!stats) return;
      expect(stats.ringAdds).toBeGreaterThan(0);
      expect(stats.fallbackAdds).toBeLessThan(stats.ringAdds / 4);
    });

    it('WebGPU falls back to writeBuffer when no staging buffer is mapped', async (ctx) => {
      // one buffer, and several batches in a present: the later batches find it unmapped
      const stats = await stagingRun(ctx, SMALL_ATLAS, { slots: 1 }, ['normal', 'odd']);
      if (!stats) return;
      expect(stats.ringAdds).toBeGreaterThan(0);
      expect(stats.fallbackAdds).toBeGreaterThan(0);
      expect(stats.writes).toBeGreaterThan(0);
    });

    it('WebGPU draws batches bigger than one staging buffer', async (ctx) => {
      // 16 KB buffers: a batch of masks needs several, and the huge masks do not fit any
      const stats = await stagingRun(ctx, {}, { slots: 4, startBytes: 4096, maxBytes: 16384 }, [
        'normal',
        'wide',
        'huge',
      ]);
      if (!stats) return;
      expect(stats.ringAdds).toBeGreaterThan(0);
      expect(stats.fallbackAdds).toBeGreaterThan(0);
      expect(stats.stagingBytes).toBeLessThanOrEqual(4 * 16384);
    });
  },
);
