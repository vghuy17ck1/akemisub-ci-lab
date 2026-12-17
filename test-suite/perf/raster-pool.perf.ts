// Frame time with raster workers against the single-thread path, in Chromium with real workers.
// The pool runs beside the renderer in the page, the same split the layout worker uses. Output
// must be identical for every worker count. Writes test-suite/results/perf/raster-pool-<browser>.json.
// Run: pnpm exec vitest run --project perf test-suite/perf/raster-pool.perf.ts
// PERF_BROWSER=firefox picks another browser. VITE_PERF_TAG=4cores is added to the result file name.
import {
  CpuRenderer,
  FontManager,
  type FramePlan,
  parseAss,
  type RasterJob,
  type RasterPool,
  type RasterResult,
  type RasterWorkerLike,
  WorkerRasterPool,
} from '@akemisub/core';
import { expect, it } from 'vitest';
import { commands, server } from 'vitest/browser';

// Vite puts VITE_ variables on import.meta.env
const tag = (import.meta as { env?: Record<string, string | undefined> }).env?.['VITE_PERF_TAG'];
const WIDTH = 1920;
const HEIGHT = 1080;
const FRAMES = 120;
const FRAME_MS = 1000 / 24;
const WORKER_COUNTS = [0, 1, 2, 3];
const RASTER_WORKER_URL = new URL(
  '../../packages/core/dist/worker/raster-worker.js',
  import.meta.url,
);

const fontFiles = ['Lato-Regular.ttf', 'Roboto.ttf', 'Arial.ttf', 'GandhiSans-Bold.otf'];

const scripts = [
  'fixtures/stress/perf/dense-blur.ass',
  'fixtures/stress/perf/static-many.ass',
  'fixtures/stress/perf/timed-many.ass',
  '.cache/jassub-tests/test/fixtures/subtitles/Kusriya S2 OP1v3.ass',
  '.cache/jassub-tests/test/fixtures/subtitles/beastars.ass',
];

const fontUrl = (file: string): URL =>
  new URL(`../.cache/jassub-tests/test/fixtures/fonts/${file}`, import.meta.url);

// Counts what the pool did, so a silent fallback to the layout thread shows up.
class CountingPool implements RasterPool {
  readonly size: number;
  readonly perWorker: number[];
  failures = 0;
  private readonly inner: WorkerRasterPool;
  constructor(size: number) {
    this.size = size;
    this.perWorker = new Array(size).fill(0);
    this.inner = new WorkerRasterPool(
      size,
      () => new Worker(RASTER_WORKER_URL, { type: 'module' }) as unknown as RasterWorkerLike,
    );
  }
  get started(): boolean {
    return this.inner.started;
  }
  start(): void {
    this.inner.start();
  }
  async run(worker: number, job: RasterJob): Promise<RasterResult> {
    this.perWorker[worker] = (this.perWorker[worker] ?? 0) + job.composites.length;
    try {
      return await this.inner.run(worker, job);
    } catch (error) {
      this.failures++;
      throw error;
    }
  }
  // A job with no work, so every worker module is loaded before the first timed frame.
  async warm(): Promise<void> {
    this.start();
    const empty = { type: 'job', id: 0, tileOrder: 4, glyphs: [], composites: [] } as const;
    await Promise.all(Array.from({ length: this.size }, (_, w) => this.inner.run(w, empty)));
  }
  destroy(): void {
    this.inner.destroy();
  }
}

function checksum(plan: FramePlan): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < plan.count; i++) {
    const w = plan.width[i] as number;
    const h = plan.height[i] as number;
    const stride = plan.stride[i] as number;
    const base = plan.offset[i] as number;
    const buf = plan.buffers[i] as Uint8Array;
    hash = Math.imul(hash ^ (plan.dstX[i] as number), 0x01000193);
    hash = Math.imul(hash ^ (plan.dstY[i] as number), 0x01000193);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        hash = Math.imul(hash ^ (buf[base + y * stride + x] as number), 0x01000193);
      }
    }
  }
  return hash >>> 0;
}

const round = (v: number): number => Math.round(v * 100) / 100;
const mean = (v: number[]): number => round(v.reduce((a, b) => a + b, 0) / v.length);
const percentile = (v: number[], p: number): number =>
  round([...v].sort((a, b) => a - b)[Math.floor(v.length * p)] ?? 0);

it('raster workers against one thread', async () => {
  const fonts = await FontManager.create({ defaultFamily: 'Lato' });
  await fonts.addFonts(
    await Promise.all(
      fontFiles.map(async (name) => ({
        name,
        data: new Uint8Array(await (await fetch(fontUrl(name))).arrayBuffer()),
      })),
    ),
  );

  const results: Record<string, Record<string, unknown>> = {};
  for (const path of scripts) {
    const text = await commands.readFile(`test-suite/${path}`);
    const track = parseAss(text);
    let t0 = Number.POSITIVE_INFINITY;
    for (let i = 0; i < track.events.count; i++) t0 = Math.min(t0, track.events.start[i] as number);
    const sums: number[][] = [];
    results[path] = {};
    for (const workers of WORKER_COUNTS) {
      const pool = workers > 0 ? new CountingPool(workers) : null;
      const cpu = new CpuRenderer({
        fonts,
        script: text,
        width: WIDTH,
        height: HEIGHT,
        ...(pool && { rasterPool: pool }),
      });
      await pool?.warm();
      const frameMs: number[] = [];
      const sum: number[] = [];
      for (let k = 0; k < FRAMES; k++) {
        const start = performance.now();
        const plan = await cpu.render(Math.round(t0 + 100 + k * FRAME_MS));
        frameMs.push(performance.now() - start);
        sum.push(checksum(plan));
      }
      sums.push(sum);
      (results[path] as Record<string, unknown>)[`workers${workers}`] = {
        meanFrameMs: mean(frameMs),
        p50FrameMs: percentile(frameMs, 0.5),
        p95FrameMs: percentile(frameMs, 0.95),
        maxFrameMs: round(Math.max(...frameMs)),
        compositesPerWorker: pool?.perWorker ?? [],
        poolFailures: pool?.failures ?? 0,
      };
      pool?.destroy();
    }
    for (let i = 1; i < sums.length; i++) {
      expect(sums[i], `${path}: ${WORKER_COUNTS[i]} workers`).toEqual(sums[0]);
    }
  }
  await commands.writeFile(
    `test-suite/results/perf/raster-pool-${server.browser}${tag ? `-${tag}` : ''}.json`,
    `${JSON.stringify({ date: new Date().toISOString(), frame: `${WIDTH}x${HEIGHT}`, frames: FRAMES, cpu: 'AMD Ryzen 7 7800X3D, 16 threads', results }, null, 2)}\n`,
  );
});
