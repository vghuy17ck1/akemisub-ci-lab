// A lost WebGL context or WebGPU device: the tier starts again on the same canvas and draws the
// last plan again, or tells its owner when it cannot.
import {
  CpuRenderer,
  createWebGpuDevice,
  FontManager,
  type FramePlan,
  RecoveringDevice,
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
import { webglWorks, webgpuWorks } from '../src/gpu-features.ts';
import { particleScript } from '../src/particle-script.ts';

const WIDTH = 480;
const HEIGHT = 270;
const LATO_URL = new URL('../fonts/files/Lato-Regular.ttf', import.meta.url).href;

async function makePlan(): Promise<FramePlan> {
  const fonts = await FontManager.create({});
  await fonts.addFonts([
    { name: 'Lato-Regular.ttf', data: new Uint8Array(await (await fetch(LATO_URL)).arrayBuffer()) },
  ]);
  const renderer = new CpuRenderer({
    fonts,
    script: particleScript(300),
    width: WIDTH,
    height: HEIGHT,
  });
  const plan = await renderer.render(100);
  expect(plan.count).toBeGreaterThan(0);
  return plan;
}

// The canvas is read in the task that drew it, so the redraw after a recovery is read as it is made
function readOnPresent(device: RenderDevice, canvas: OffscreenCanvas, into: Uint8ClampedArray[]) {
  const present = device.present.bind(device);
  device.present = (plan, matrix) => {
    present(plan, matrix);
    void readCanvas(canvas, WIDTH, HEIGHT).then((pixels) => into.push(pixels));
  };
  return device;
}

async function recovers(
  canvas: OffscreenCanvas,
  first: RenderDevice,
  remake: () => Promise<RenderDevice>,
  lose: () => void,
): Promise<void> {
  const redraws: Uint8ClampedArray[] = [];
  const device = new RecoveringDevice(
    canvas,
    first,
    async () => readOnPresent(await remake(), canvas, redraws),
    1000,
  );
  let lostReason: string | undefined;
  device.onLost((reason) => {
    lostReason = reason;
  });
  const plan = await makePlan();
  const expected = cpuPixels(plan, WIDTH, HEIGHT);
  device.resize(WIDTH, HEIGHT);
  await waitReady(device);
  device.present(plan);
  expect(compare(await readCanvas(canvas, WIDTH, HEIGHT), expected).differing).toBe(0);

  lose();
  await expect.poll(() => redraws.length, { timeout: 5000 }).toBe(1);
  expect(lostReason).toBeUndefined();
  expect(device.current).not.toBe(first);
  const result = compare(redraws[0] as Uint8ClampedArray, expected);
  expect(result.differing, JSON.stringify(result)).toBe(0);

  // the frame after the recovery
  await waitReady(device);
  device.present(plan);
  expect(compare(await readCanvas(canvas, WIDTH, HEIGHT), expected).differing).toBe(0);
  device.destroy();
}

describe.skipIf(typeof OffscreenCanvas === 'undefined')('a lost GPU context', () => {
  const webgl = [
    ['WebGL2', 'webgl2', (c: OffscreenCanvas) => new WebGl2Device(c)],
    ['WebGL1', 'webgl', (c: OffscreenCanvas) => new WebGl1Device(c)],
  ] as const;

  for (const [name, id, make] of webgl) {
    it.skipIf(!webglWorks(id))(
      `${name} draws the last frame again when the context comes back`,
      async () => {
        const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
        const first = make(canvas);
        const ext = (canvas.getContext(id) as WebGLRenderingContext).getExtension(
          'WEBGL_lose_context',
        );
        await recovers(
          canvas,
          first,
          () => Promise.resolve(make(canvas)),
          () => {
            // a context can be restored only after the lost event has been handled
            canvas.addEventListener(
              'webglcontextlost',
              () => setTimeout(() => ext?.restoreContext()),
              {
                once: true,
              },
            );
            ext?.loseContext();
          },
        );
      },
    );

    it.skipIf(!webglWorks(id))(
      `${name} tells its owner when the context does not come back`,
      async () => {
        const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
        const device = new RecoveringDevice(
          canvas,
          make(canvas),
          () => Promise.resolve(make(canvas)),
          200,
        );
        const reasons: string[] = [];
        device.onLost((reason) => reasons.push(reason));
        device.resize(WIDTH, HEIGHT);
        (canvas.getContext(id) as WebGLRenderingContext)
          .getExtension('WEBGL_lose_context')
          ?.loseContext();
        await expect.poll(() => reasons.length, { timeout: 5000 }).toBe(1);
        expect(reasons[0]).toContain('lost');
        // a plan after that draws nothing and does not throw
        device.present(await makePlan());
        device.destroy();
      },
    );

    it.skipIf(!webglWorks(id))(
      `${name} gives the tier up when its shaders do not link`,
      async () => {
        const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
        const first = make(canvas);
        const gl = canvas.getContext(id) as WebGLRenderingContext;
        // the first draw finds the program broken
        const query = gl.getProgramParameter.bind(gl);
        gl.getProgramParameter = (program, name) =>
          name === gl.LINK_STATUS ? false : query(program, name);
        let remade = 0;
        const device = new RecoveringDevice(canvas, first, () => {
          remade++;
          return Promise.resolve(make(canvas));
        });
        const reasons: string[] = [];
        device.onLost((reason) => reasons.push(reason));
        device.resize(WIDTH, HEIGHT);
        const plan = await makePlan();
        device.present(plan);
        device.present(plan);
        await expect.poll(() => reasons.length).toBe(1);
        expect(reasons[0]).toContain('shader program');
        expect(remade).toBe(0);
        device.destroy();
      },
    );
  }

  it('WebGPU draws the last frame again on a new device', async (ctx) => {
    if (!(await webgpuWorks())) {
      ctx.skip('WebGPU cannot finish a frame here');
      return;
    }
    const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
    const first = await createWebGpuDevice(canvas);
    await recovers(
      canvas,
      first,
      () => createWebGpuDevice(canvas),
      () => (first as unknown as { device: GPUDevice }).device.destroy(),
    );
  });
});
