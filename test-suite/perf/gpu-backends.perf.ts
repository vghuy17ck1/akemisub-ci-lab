// What each render tier costs per frame on the M11 stress scripts at 1080p: the time of the
// present call, the time until the GPU has finished the frame, bytes uploaded and the share of
// frames that took longer than one frame at 24 fps. The renderer runs on the page thread and the
// devices draw on an OffscreenCanvas (a page canvas where the browser has none), the same calls the
// worker makes. WebGL2 and WebGPU run twice,
// with the atlas that keeps masks between frames and without (the old behavior, every mask
// uploaded every frame). Writes test-suite/results/perf/gpu-backends-<browser>.json.
// Run: pnpm exec vitest run --project perf test-suite/perf/gpu-backends.perf.ts
// PERF_BROWSER=firefox picks another browser. VITE_PERF_SCRIPT=kusriya keeps the scripts whose path has that text.
import {
  Canvas2dDevice,
  CpuRenderer,
  createWebGpuDevice,
  FontManager,
  type RenderCanvas,
  type RenderDevice,
  WebGl1Device,
  WebGl2Device,
} from '@akemisub/core';
import { it } from 'vitest';
import { commands, server } from 'vitest/browser';
import { scratchCanvas } from '../src/gpu-compare.ts';
import { particleScript } from '../src/particle-script.ts';

const WIDTH = 1920;
const HEIGHT = 1080;
const FRAMES = 120;
const FRAME_MS = 1000 / 24;
const BATCH = 60;

const fontFiles = ['Lato-Regular.ttf', 'Roboto.ttf', 'Arial.ttf', 'GandhiSans-Bold.otf'];

const scripts = [
  'fixtures/stress/perf/dense-blur.ass',
  'fixtures/stress/perf/static-many.ass',
  'fixtures/stress/perf/timed-many.ass',
  '.cache/jassub-tests/test/fixtures/subtitles/Kusriya S2 OP1v3.ass',
  '.cache/jassub-tests/test/fixtures/subtitles/beastars.ass',
  'particles-15000',
];

const fontUrl = (file: string): URL =>
  new URL(`../.cache/jassub-tests/test/fixtures/fonts/${file}`, import.meta.url);

const round = (v: number): number => Math.round(v * 100) / 100;
const mean = (v: number[]): number => round(v.reduce((a, b) => a + b, 0) / v.length);
const percentile = (v: number[], p: number): number =>
  round([...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * p))] ?? 0);

interface Tier {
  readonly name: string;
  readonly make: (canvas: RenderCanvas) => Promise<RenderDevice | null>;
  // the device filters the masks (CpuRenderer option gpuFilters)
  readonly gpuFilters?: boolean;
}

async function hasWebGpu(): Promise<boolean> {
  const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  return !!(await gpu?.requestAdapter().catch(() => null));
}

// The GPU has finished the frame when a fence or the queue says so, and for WebGL1 after finish()
async function finished(device: RenderDevice): Promise<void> {
  if (device instanceof WebGl1Device) {
    device.waitIdle();
    return;
  }
  while (device.ready && !device.ready()) await new Promise((resolve) => setTimeout(resolve, 0));
}

const pixel = new Uint8Array(4);

// The GPU has run everything submitted so far. WebGL2 reads one pixel back: in Chromium, fences on a
// canvas that shows no frame report late and finish() does not wait.
async function idle(device: RenderDevice, canvas: RenderCanvas): Promise<boolean> {
  if (device instanceof WebGl2Device) {
    const gl = canvas.getContext('webgl2') as WebGL2RenderingContext;
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return true;
  }
  const gpu = (device as unknown as { device?: GPUDevice }).device;
  if (!gpu?.queue) return false;
  await gpu.queue.onSubmittedWorkDone();
  return true;
}

function stats(device: RenderDevice): { uploadedBytes: number; hits: number; evictions: number } {
  const s = (device as { atlasStats?: { uploadedBytes: number; hits: number; evictions: number } })
    .atlasStats;
  return s ?? { uploadedBytes: 0, hits: 0, evictions: 0 };
}

it('render tiers on the stress scripts', async () => {
  const fonts = await FontManager.create({ defaultFamily: 'Lato' });
  await fonts.addFonts(
    await Promise.all(
      fontFiles.map(async (name) => ({
        name,
        data: new Uint8Array(await (await fetch(fontUrl(name))).arrayBuffer()),
      })),
    ),
  );

  const tiers: Tier[] = [
    { name: 'canvas2d', make: (c) => Promise.resolve(new Canvas2dDevice(c)) },
    { name: 'webgl1', make: (c) => Promise.resolve(new WebGl1Device(c)) },
    { name: 'webgl2', make: (c) => Promise.resolve(new WebGl2Device(c)) },
    { name: 'webgl2-no-cache', make: (c) => Promise.resolve(new WebGl2Device(c, { maxPages: 0 })) },
    {
      name: 'webgpu',
      make: async (c) => ((await hasWebGpu()) ? await createWebGpuDevice(c) : null),
    },
    {
      name: 'webgpu-gpu-filters',
      gpuFilters: true,
      make: async (c) => ((await hasWebGpu()) ? await createWebGpuDevice(c) : null),
    },
    {
      name: 'webgpu-no-cache',
      make: async (c) =>
        (await hasWebGpu()) ? await createWebGpuDevice(c, { maxPages: 0 }) : null,
    },
  ];

  const results: Record<string, Record<string, unknown>> = {};
  const only = (import.meta as { env?: Record<string, string | undefined> }).env?.[
    'VITE_PERF_SCRIPT'
  ]?.toLowerCase();
  for (const path of scripts.filter((p) => !only || p.toLowerCase().includes(only))) {
    const text =
      path === 'particles-15000' ? particleScript() : await commands.readFile(`test-suite/${path}`);
    const renderer = new CpuRenderer({ fonts, script: text, width: WIDTH, height: HEIGHT });
    let t0 = Number.POSITIVE_INFINITY;
    const track = renderer.track;
    for (let i = 0; i < track.events.count; i++) {
      t0 = Math.min(t0, track.events.start[i] as number);
    }
    results[path] = {};
    for (const tier of tiers) {
      const canvas = scratchCanvas(WIDTH, HEIGHT);
      const device = await tier.make(canvas);
      if (!device) {
        (results[path] as Record<string, unknown>)[tier.name] = 'not available';
        continue;
      }
      device.resize(WIDTH, HEIGHT);
      // a fresh renderer per tier, so every tier sees the same frames from the same start
      const frames = new CpuRenderer({
        fonts,
        script: text,
        width: WIDTH,
        height: HEIGHT,
        ...(tier.gpuFilters && { gpuFilters: true }),
      });
      const presentMs: number[] = [];
      const gpuMs: number[] = [];
      const renderMs: number[] = [];
      const totalMs: number[] = [];
      let images = 0;
      for (let k = 0; k < FRAMES; k++) {
        const renderStart = performance.now();
        const plan = await frames.render(Math.round(t0 + 100 + k * FRAME_MS));
        renderMs.push(performance.now() - renderStart);
        images += plan.count;
        const start = performance.now();
        device.present(plan);
        const submitted = performance.now();
        await finished(device);
        presentMs.push(submitted - start);
        gpuMs.push(performance.now() - start);
        totalMs.push((renderMs[k] as number) + (gpuMs[k] as number));
      }
      const s = stats(device);
      // one frame presented BATCH times back to back, then one wait. Present throughput with the
      // masks in the atlas, so an upper bound of the GPU time (it includes the CPU side of present)
      const steady = await frames.render(Math.round(t0 + 100 + 30 * FRAME_MS));
      const batchStart = performance.now();
      for (let k = 0; k < BATCH; k++) device.present(steady);
      await finished(device);
      const steadyMs = (performance.now() - batchStart) / BATCH;
      // changing frames again, each waited on until the GPU is idle: present plus GPU time
      const doneMs: number[] = [];
      const afterPresentMs: number[] = [];
      const again = new CpuRenderer({
        fonts,
        script: text,
        width: WIDTH,
        height: HEIGHT,
        ...(tier.gpuFilters && { gpuFilters: true }),
      });
      for (let k = 0; k < FRAMES; k++) {
        const plan = await again.render(Math.round(t0 + 100 + k * FRAME_MS));
        await idle(device, canvas);
        const start = performance.now();
        device.present(plan);
        const submitted = performance.now();
        if (!(await idle(device, canvas))) break;
        doneMs.push(performance.now() - start);
        afterPresentMs.push(performance.now() - submitted);
      }
      (results[path] as Record<string, unknown>)[tier.name] = {
        presentMeanMs: mean(presentMs),
        presentP95Ms: percentile(presentMs, 0.95),
        frameMeanMs: mean(gpuMs),
        frameP50Ms: percentile(gpuMs, 0.5),
        frameP95Ms: percentile(gpuMs, 0.95),
        frameP99Ms: percentile(gpuMs, 0.99),
        // layout and raster on the CPU (with the filters unless the device makes them)
        renderMeanMs: mean(renderMs),
        renderP95Ms: percentile(renderMs, 0.95),
        // render plus the GPU frame, one after the other as on one thread
        totalMeanMs: mean(totalMs),
        totalP50Ms: percentile(totalMs, 0.5),
        totalP95Ms: percentile(totalMs, 0.95),
        totalOverBudgetFrames: totalMs.filter((v) => v > FRAME_MS).length,
        // frames that would not have fit in the time of one frame at 24 fps
        overBudgetFrames: gpuMs.filter((v) => v > FRAME_MS).length,
        imagesPerFrame: Math.round(images / FRAMES),
        uploadedKBPerFrame: Math.round(s.uploadedBytes / FRAMES / 1024),
        // the three slowest frames: index, time of the present call, time until finished
        slowest: gpuMs
          .map((total, k) => ({
            frame: k,
            presentMs: round(presentMs[k] as number),
            totalMs: round(total),
          }))
          .sort((a, b) => b.totalMs - a.totalMs)
          .slice(0, 3),
        // present throughput over BATCH repeats of one frame, an upper bound of the GPU time
        steadyGpuMs: round(steadyMs),
        // present until the GPU is idle, per changing frame (WebGL2 and WebGPU only)
        ...(doneMs.length > 0 && {
          doneP50Ms: percentile(doneMs, 0.5),
          doneP95Ms: percentile(doneMs, 0.95),
          doneP99Ms: percentile(doneMs, 0.99),
          // the part after the present call returned: GPU time plus the wait for its report
          afterPresentP50Ms: percentile(afterPresentMs, 0.5),
          afterPresentP95Ms: percentile(afterPresentMs, 0.95),
        }),
        atlasHits: s.hits,
        atlasEvictions: s.evictions,
      };
      device.destroy();
    }
  }
  await commands.writeFile(
    `test-suite/results/perf/gpu-backends-${server.browser}.json`,
    `${JSON.stringify({ date: new Date().toISOString(), frame: `${WIDTH}x${HEIGHT}`, frames: FRAMES, cpu: 'AMD Ryzen 7 7800X3D, 16 threads', results }, null, 2)}\n`,
  );
}, 1_200_000);
