// How much of a frame is rasterizing (glyph and drawing scan conversion), with the raster pool
// off and on. Off: the time inside BitmapCache.construct, which is the work a GPU coverage raster
// would replace. On: the time the frame waits for the pool jobs (makeMasks), the part of the
// critical path the pool does not hide. Writes test-suite/results/perf/raster-share-<browser>[-tag].json.
// Run: pnpm exec vitest run --project perf test-suite/perf/raster-share.perf.ts
// VITE_PERF_TAG=2cores is added to the result file name.
import {
  BitmapCache,
  CpuRenderer,
  FontManager,
  parseAss,
  type RasterWorkerLike,
  WorkerRasterPool,
} from '@akemisub/core';
import { it } from 'vitest';
import { commands, server } from 'vitest/browser';

const tag = (import.meta as { env?: Record<string, string | undefined> }).env?.['VITE_PERF_TAG'];
const WIDTH = 1920;
const HEIGHT = 1080;
const FRAMES = 120;
const FRAME_MS = 1000 / 24;
const POOL_SIZE = 3;
const RASTER_WORKER_URL = new URL(
  '../../packages/core/dist/worker/raster-worker.js',
  import.meta.url,
);
const fontFiles = ['Lato-Regular.ttf', 'Roboto.ttf', 'Arial.ttf', 'GandhiSans-Bold.otf'];
const scripts = [
  'fixtures/stress/perf/many-fonts.ass',
  '.cache/jassub-tests/test/fixtures/subtitles/Kusriya S2 OP1v3.ass',
  '.cache/jassub-tests/test/fixtures/subtitles/beastars.ass',
];
const fontUrl = (file: string): URL =>
  new URL(`../.cache/jassub-tests/test/fixtures/fonts/${file}`, import.meta.url);

type Method = (...args: unknown[]) => unknown;

// Adds the time of each call of a method (also an async one, until it settles) to a counter
function timeMethod(proto: object, name: string): { total: () => number; reset: () => void } {
  const target = proto as Record<string, Method>;
  const original = target[name] as Method;
  let total = 0;
  target[name] = function (this: unknown, ...args: unknown[]) {
    const start = performance.now();
    const result = original.apply(this, args);
    if (result instanceof Promise) {
      return result.finally(() => {
        total += performance.now() - start;
      });
    }
    total += performance.now() - start;
    return result;
  };
  return {
    total: () => total,
    reset: () => {
      total = 0;
    },
  };
}

const round = (v: number): number => Math.round(v * 100) / 100;
const sum = (v: number[]): number => v.reduce((a, b) => a + b, 0);
const percentile = (v: number[], p: number): number =>
  round([...v].sort((a, b) => a - b)[Math.floor(v.length * p)] ?? 0);

it('raster share of the frame', async () => {
  const fonts = await FontManager.create({ defaultFamily: 'Lato' });
  await fonts.addFonts(
    await Promise.all(
      fontFiles.map(async (name) => ({
        name,
        data: new Uint8Array(await (await fetch(fontUrl(name))).arrayBuffer()),
      })),
    ),
  );
  const construct = timeMethod(BitmapCache.prototype, 'construct');
  const wait = timeMethod(CpuRenderer.prototype, 'makeMasks');
  const results: Record<string, Record<string, unknown>> = {};
  for (const path of scripts) {
    const text = await commands.readFile(`test-suite/${path}`);
    const track = parseAss(text);
    let t0 = Number.POSITIVE_INFINITY;
    for (let i = 0; i < track.events.count; i++) t0 = Math.min(t0, track.events.start[i] as number);
    results[path] = {};
    for (const pooled of [false, true]) {
      const pool = pooled
        ? new WorkerRasterPool(
            POOL_SIZE,
            () => new Worker(RASTER_WORKER_URL, { type: 'module' }) as unknown as RasterWorkerLike,
          )
        : null;
      const cpu = new CpuRenderer({
        fonts,
        script: text,
        width: WIDTH,
        height: HEIGHT,
        ...(pool && { rasterPool: pool }),
      });
      const frameMs: number[] = [];
      const rasterMs: number[] = [];
      for (let k = 0; k < FRAMES; k++) {
        construct.reset();
        wait.reset();
        const start = performance.now();
        await cpu.render(Math.round(t0 + 100 + k * FRAME_MS));
        frameMs.push(performance.now() - start);
        // off: the scan conversion itself; on: the wait for the workers
        rasterMs.push(pooled ? wait.total() : construct.total());
      }
      const slow = frameMs
        .map((ms, i) => ({ ms, i }))
        .sort((a, b) => b.ms - a.ms)
        .slice(0, Math.ceil(FRAMES * 0.05));
      (results[path] as Record<string, unknown>)[pooled ? `pool-${POOL_SIZE}` : 'pool-0'] = {
        meanFrameMs: round(sum(frameMs) / FRAMES),
        p95FrameMs: percentile(frameMs, 0.95),
        meanRasterMs: round(sum(rasterMs) / FRAMES),
        p95RasterMs: percentile(rasterMs, 0.95),
        rasterShareOfMean: Math.round((100 * sum(rasterMs)) / sum(frameMs)),
        rasterShareOfSlowFrames: Math.round(
          (100 * sum(slow.map(({ i }) => rasterMs[i] as number))) / sum(slow.map(({ ms }) => ms)),
        ),
      };
      pool?.destroy();
    }
  }
  await commands.writeFile(
    `test-suite/results/perf/raster-share-${server.browser}${tag ? `-${tag}` : ''}.json`,
    `${JSON.stringify({ date: new Date().toISOString(), frame: `${WIDTH}x${HEIGHT}`, results }, null, 2)}\n`,
  );
}, 900_000);
