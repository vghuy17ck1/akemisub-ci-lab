// The particle script (many small \p1 shapes with \move, \fad, \blur and a \t scale to zero) drawn
// by the GPU devices against the CPU compositor, at times with full alpha, a fade and shapes that
// have shrunk to an empty mask.
import {
  CpuRenderer,
  createWebGpuDevice,
  FontManager,
  type RenderDevice,
  WebGl2Device,
} from '@akemisub/core';
import { describe, expect, it } from 'vitest';
import {
  compare,
  straight as cpuPixels,
  readBack as readCanvas,
  waitReady,
} from '../src/gpu-compare.ts';
import { webglWorks, webgpuWorks } from '../src/gpu-features.ts';
import { particleScript } from '../src/particle-script.ts';

const WIDTH = 480;
const HEIGHT = 270;
const PARTICLES = 600;
const TIMES_MS = [0, 100, 2500, 4700, 4900, 4990];
const LATO_URL = new URL('../fonts/files/Lato-Regular.ttf', import.meta.url).href;

async function run(device: RenderDevice, canvas: OffscreenCanvas): Promise<void> {
  const fonts = await FontManager.create({});
  await fonts.addFonts([
    { name: 'Lato-Regular.ttf', data: new Uint8Array(await (await fetch(LATO_URL)).arrayBuffer()) },
  ]);
  const renderer = new CpuRenderer({
    fonts,
    script: particleScript(PARTICLES),
    width: WIDTH,
    height: HEIGHT,
  });
  device.resize(WIDTH, HEIGHT);
  const counts: number[] = [];
  for (const time of TIMES_MS) {
    const plan = await renderer.render(time);
    counts.push(plan.count);
    const expected = cpuPixels(plan, WIDTH, HEIGHT);
    await waitReady(device);
    device.present(plan);
    const result = compare(await readCanvas(canvas, WIDTH, HEIGHT), expected);
    expect(result.differing, `${time} ms: ${JSON.stringify(result)}`).toBe(0);
  }
  // some frames have all particles, some have lost them to empty masks
  expect(Math.max(...counts)).toBeGreaterThan(0);
  expect(Math.min(...counts)).toBeLessThan(Math.max(...counts));
}

describe.skipIf(typeof OffscreenCanvas === 'undefined')('particles on the GPU devices', () => {
  it.skipIf(!webglWorks('webgl2'))('WebGL2 matches the CPU compositor', async () => {
    const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
    const device = new WebGl2Device(canvas);
    try {
      await run(device, canvas);
      expect(device.atlasStats.hits).toBeGreaterThan(0);
    } finally {
      device.destroy();
    }
  });

  it('WebGPU matches the CPU compositor', async (ctx) => {
    if (!(await webgpuWorks())) {
      ctx.skip('WebGPU cannot finish a frame here');
      return;
    }
    const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
    const device = await createWebGpuDevice(canvas);
    try {
      await run(device, canvas);
      expect(device.atlasStats.hits).toBeGreaterThan(0);
    } finally {
      device.destroy();
    }
  });
});
