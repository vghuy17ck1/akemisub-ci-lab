// The stage fixtures drawn by each render tier in a browser and graded against the native libass
// references: WebGPU and WebGL2 must be GOOD, WebGL1 BAD. Canvas2D draws the CPU bytes, but its
// readback loses a little at partial alpha, so it is held to GOOD.
import {
  Canvas2dDevice,
  createWebGpuDevice,
  type RenderCanvas,
  type RenderDevice,
  WebGl1Device,
  WebGl2Device,
} from '@akemisub/core';
import { describe, expect, it } from 'vitest';
import { gradeStagesOnDevice } from '../src/browser-stages.ts';
import type { Grade } from '../src/compare.ts';
import { webglWorks, webgpuWorks } from '../src/gpu-features.ts';

const RANK: Record<Grade, number> = { SAME: 0, GOOD: 1, BAD: 2, FAIL: 3 };

const tiers: readonly {
  name: string;
  limit: Grade;
  make: (canvas: RenderCanvas) => Promise<RenderDevice | null>;
}[] = [
  { name: 'canvas2d', limit: 'GOOD', make: (c) => Promise.resolve(new Canvas2dDevice(c)) },
  {
    name: 'webgl2',
    limit: 'GOOD',
    make: (c) => Promise.resolve(webglWorks('webgl2') ? new WebGl2Device(c) : null),
  },
  {
    name: 'webgl1',
    limit: 'BAD',
    make: (c) => Promise.resolve(webglWorks('webgl') ? new WebGl1Device(c) : null),
  },
  {
    name: 'webgpu',
    limit: 'GOOD',
    make: async (c) => {
      return (await webgpuWorks()) ? await createWebGpuDevice(c) : null;
    },
  },
];

// 41 CPU renders per tier. Firefox in a full parallel run takes 6 to 16 s a tier, the first tier
// paying for cold font and fixture fetches.
describe('stage fixtures per render tier', { timeout: 60_000 }, () => {
  for (const tier of tiers) {
    it(`${tier.name} grades every stage at ${tier.limit} or better`, async (ctx) => {
      const results = await gradeStagesOnDevice(tier.make);
      if (!results) return ctx.skip();
      expect(results.length).toBeGreaterThan(30);
      const worst = results.filter((r) => RANK[r.grade] > RANK[tier.limit]);
      expect(worst).toEqual([]);
    });
  }
});
