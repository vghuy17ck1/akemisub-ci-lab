// What the raster pool does in a frame: the passes of the layout thread, the wait for the pool,
// the jobs (size, time from dispatch to result, time to run the job on this thread) and the share of
// the frame the pool cannot take. The renderer runs on the page thread with real raster workers.
// Writes test-suite/results/perf/raster-pool-frame-<browser>.json.
// Run: pnpm exec vitest run --project perf test-suite/perf/raster-pool-frame.perf.ts
// VITE_PERF_SCRIPT=beastars keeps the scripts whose path has that text, VITE_PERF_WASM=1 uses the
// kernels in every thread.
import { endParkedWorkers, FontManager } from '@akemisub/core';
import { wasmAssBytes } from '@akemisub/wasm-ass';
import { it } from 'vitest';
import { commands, server } from 'vitest/browser';
import type { RasterPool } from '../../packages/core/dist/raster/pool-jobs.js';
import {
  type RasterJob,
  RasterJobRunner,
  type RasterResult,
} from '../../packages/core/dist/raster/raster-job.js';
import { CpuRenderer } from '../../packages/core/dist/render/cpu-renderer.js';
import {
  type RasterWorkerLike,
  WorkerRasterPool,
} from '../../packages/core/dist/worker/raster-worker-pool.js';
import { createKernels } from '../../packages/wasm-ass/dist/kernels.js';
import { particleScript } from '../src/particle-script.ts';

const WIDTH = 1920;
const HEIGHT = 1080;
const FRAMES = 90;
const SKIP = 40;
const FRAME_MS = 1000 / 24;
const POOL_SIZE = 3;

const fontFiles = [
  'AllisonScript.otf',
  'Arial.ttf',
  'Lato-Regular.ttf',
  'Roboto.ttf',
  'GandhiSans-Bold.otf',
];
const scripts = [
  '.cache/jassub-tests/test/fixtures/subtitles/beastars.ass',
  '.cache/jassub-tests/test/fixtures/subtitles/Kusriya S2 OP1v3.ass',
  'particles-15000',
];

const wasm = (import.meta as { env?: { VITE_PERF_WASM?: string } }).env?.VITE_PERF_WASM === '1';
const KERNELS_URL = new URL('../../packages/wasm-ass/dist/kernels.js', import.meta.url).href;
const RASTER_WORKER_URL = new URL(
  '../../packages/core/dist/worker/raster-worker.js',
  import.meta.url,
).href;

const fontUrl = (file: string): URL =>
  new URL(`../.cache/jassub-tests/test/fixtures/fonts/${file}`, import.meta.url);
const round = (v: number): number => Math.round(v * 100) / 100;
const mean = (v: number[]): number => round(v.reduce((a, b) => a + b, 0) / Math.max(1, v.length));

function shimmed(href: string): string {
  const shim = URL.createObjectURL(
    new Blob(['globalThis.__vitest_browser_runner__ = { wrapDynamicImport: (f) => f() };'], {
      type: 'text/javascript',
    }),
  );
  const source = `import ${JSON.stringify(shim)};\nimport ${JSON.stringify(href)};`;
  return URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
}

interface JobTiming {
  dispatchToResultMs: number;
  runHereMs: number;
  sendMs: number;
  computeMs: number;
  returnMs: number;
  glyphs: number;
  glyphsToFill: number;
  composites: number;
  sentBytes: number;
  resultBytes: number;
}

// Wraps the real pool and records each job
class TimingPool implements RasterPool {
  readonly inner: WorkerRasterPool;
  readonly runner = new RasterJobRunner();
  jobs: JobTiming[] = [];
  constructor(inner: WorkerRasterPool) {
    this.inner = inner;
  }
  get size(): number {
    return this.inner.size;
  }
  get started(): boolean {
    return this.inner.started;
  }
  start(): void {
    this.inner.start();
  }
  async run(worker: number, job: RasterJob): Promise<RasterResult> {
    const sentBytes = job.glyphs.reduce((a, g) => a + (g.pixels?.byteLength ?? 0), 0);
    const toFill = job.glyphs.filter((g) => g.lines).length;
    const start = performance.now();
    const startEpoch = performance.timeOrigin + start;
    const result = await this.inner.run(worker, job);
    const end = performance.now();
    const dispatchToResultMs = end - start;
    // A raster worker that adds recvAt, computeMs and postedAt (epoch ms) to its result gets the
    // split of the time; without them the three read 0
    const t = {
      recvAt: startEpoch,
      computeMs: 0,
      postedAt: performance.timeOrigin + end,
      ...(result as unknown as object),
    };
    let resultBytes = 0;
    for (const c of result.composites) {
      resultBytes += c.bm.buffer.byteLength + c.bmO.buffer.byteLength + c.bmS.buffer.byteLength;
    }
    for (const g of result.glyphs) resultBytes += g.buffer.byteLength;
    this.jobs.push({
      dispatchToResultMs,
      runHereMs: 0,
      sendMs: t.recvAt - startEpoch,
      computeMs: t.computeMs,
      returnMs: performance.timeOrigin + end - t.postedAt,
      glyphs: job.glyphs.length,
      glyphsToFill: toFill,
      composites: job.composites.length,
      sentBytes,
      resultBytes,
    });
    return result;
  }
}

it.runIf(server.browser === 'chromium')(
  'what the raster pool does in a frame',
  async () => {
    const fonts = await FontManager.create({ defaultFamily: 'Lato' });
    await fonts.addFonts(
      await Promise.all(
        fontFiles.map(async (name) => ({
          name,
          data: new Uint8Array(await (await fetch(fontUrl(name))).arrayBuffer()),
        })),
      ),
    );
    const kernels = wasm ? await createKernels(wasmAssBytes()) : null;
    const only = (
      import.meta as { env?: { VITE_PERF_SCRIPT?: string } }
    ).env?.VITE_PERF_SCRIPT?.toLowerCase();
    const results: Record<string, unknown> = {};

    for (const path of scripts.filter((p) => !only || p.toLowerCase().includes(only))) {
      const text =
        path === 'particles-15000'
          ? particleScript()
          : await commands.readFile(`test-suite/${path}`);
      const first = /^Dialogue: *\d+,(\d+):(\d+):(\d+)\.(\d+),/m.exec(text);
      const probe = new CpuRenderer({ fonts, script: text, width: WIDTH, height: HEIGHT });
      let t0 = Number.POSITIVE_INFINITY;
      for (let i = 0; i < probe.track.events.count; i++) {
        t0 = Math.min(t0, probe.track.events.start[i] as number);
      }
      void first;
      const times: number[] = [];
      for (let k = 0; k < FRAMES; k++) times.push(Math.round(t0 + 100 + k * FRAME_MS));

      const kernelOptions = kernels
        ? {
            ...(kernels.blurKernel && { blurKernel: kernels.blurKernel() }),
            ...(kernels.maskKernel && { maskKernel: kernels.maskKernel() }),
            ...(kernels.fillKernel && { fillKernel: kernels.fillKernel(4) }),
          }
        : {};

      // no pool: one thread does everything
      const single = new CpuRenderer({
        fonts,
        script: text,
        width: WIDTH,
        height: HEIGHT,
        ...kernelOptions,
      });
      const singleMs: number[] = [];
      for (const t of times) {
        const start = performance.now();
        await single.render(t);
        singleMs.push(performance.now() - start);
      }

      // the pool, with each pass timed
      const workers: Worker[] = [];
      const inner = new WorkerRasterPool(
        POOL_SIZE,
        () => {
          const w = new Worker(shimmed(RASTER_WORKER_URL), { type: 'module' });
          workers.push(w);
          return w as unknown as RasterWorkerLike;
        },
        wasm
          ? { init: { module: KERNELS_URL, bytes: wasmAssBytes() }, onReport: () => {} }
          : undefined,
      );
      const pool = new TimingPool(inner);
      const pooled = new CpuRenderer({
        fonts,
        script: text,
        width: WIDTH,
        height: HEIGHT,
        rasterPool: pool,
        ...kernelOptions,
      });
      const frames: { ms: number; jobs: JobTiming[] }[] = [];
      for (const t of times) {
        pool.jobs = [];
        const frameStart = performance.now();
        await pooled.render(t);
        frames.push({ ms: performance.now() - frameStart, jobs: pool.jobs });
      }
      endParkedWorkers();
      for (const w of workers) w.terminate();

      const steady = frames.slice(SKIP);
      const jobs = steady.flatMap((f) => f.jobs);
      results[path] = {
        singleThreadMeanMs: mean(singleMs.slice(SKIP)),
        pooledMeanMs: mean(steady.map((f) => f.ms)),
        framesWithJobs: steady.filter((f) => f.jobs.length > 0).length,
        framesTotal: steady.length,
        jobsPerFrame: mean(steady.map((f) => f.jobs.length)),
        compositesPerJob: mean(jobs.map((j) => j.composites)),
        glyphsPerJob: mean(jobs.map((j) => j.glyphs)),
        glyphsToFillPerJob: mean(jobs.map((j) => j.glyphsToFill)),
        sentKBPerJob: mean(jobs.map((j) => j.sentBytes / 1024)),
        resultKBPerJob: mean(jobs.map((j) => j.resultBytes / 1024)),
        sendMeanMs: mean(jobs.map((j) => j.sendMs)),
        computeMeanMs: mean(jobs.map((j) => j.computeMs)),
        returnMeanMs: mean(jobs.map((j) => j.returnMs)),
        dispatchToResultMeanMs: mean(jobs.map((j) => j.dispatchToResultMs)),
        dispatchToResultMaxMs: round(Math.max(0, ...jobs.map((j) => j.dispatchToResultMs))),
      };
    }

    await commands.writeFile(
      `test-suite/results/perf/raster-pool-frame-${server.browser}${wasm ? '-wasm' : ''}.json`,
      `${JSON.stringify({ date: new Date().toISOString(), wasm, poolSize: POOL_SIZE, results }, null, 2)}\n`,
    );
  },
  600_000,
);
