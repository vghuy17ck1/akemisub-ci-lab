// Frames lost in playback, AkemiSub and JASSUB in the same page on the same machine. The video time
// moves at 24 fps in real time for 6 s, the same way for both. JASSUB gets a manualRender call per
// step without waiting for the last one, like its video frame callback does, and a call that finds
// it busy is a skipped frame. AkemiSub is the real engine with a worker, per backend.
// workMs, frames and lost cover the steps only and mean the same for both, so compare those. With
// raster workers only lost is recorded.
// Writes test-suite/results/perf/playback-compare-<browser>-<run>.json.
// Run: test-suite/perf/run-playback-compare.sh, which starts one browser per script, renderer and
// backend. VITE_PERF_SCRIPT=beastars keeps the scripts whose path has that text.
// VITE_PERF_RENDERER=akemisub (default) or other runs only that renderer.
// VITE_PERF_BACKENDS=webgl2 keeps the listed backends.
// VITE_PERF_IDLE_MS=150 waits that long between setting the fonts and loading the track, like an
// app that fetches its script first. VITE_PERF_WARMUP=0 turns the engine's warm-up off.
import {
  endParkedWorkers,
  type RasterWorkerHandle,
  SubtitleEngine,
  type WorkerLike,
} from '@akemisub/core';
import { wasmAssBytes } from '@akemisub/wasm-ass';
import JASSUB from 'jassub';
import { it } from 'vitest';
import { commands, server } from 'vitest/browser';
import { particleScript } from '../src/particle-script.ts';
import { meteredWorker, readMeter } from '../src/worker-meter.ts';

const WIDTH = 1920;
const HEIGHT = 1080;
const SECONDS = 6;
const STEP_MS = 1000 / 24;

const fontFiles = [
  'AllisonScript.otf',
  'Architext.ttf',
  'Arial.ttf',
  'AveriaSerifSimpleLight.ttf',
  'CHAWP.otf',
  'FOT-TsukuCOldMinPr6N R.otf',
  'FranklinGothicBook.ttf',
  'GandhiSans-Bold.otf',
  'Lato-Regular.ttf',
  'Roboto.ttf',
];
const scripts = [
  '.cache/jassub-tests/test/fixtures/subtitles/beastars.ass',
  '.cache/jassub-tests/test/fixtures/subtitles/Kusriya S2 OP1v3.ass',
  'fixtures/stress/perf/long-text.ass',
  'fixtures/stress/perf/many-fonts.ass',
  'fixtures/stress/perf/collisions-1000.ass',
  'fixtures/stress/perf/dense-blur.ass',
  'fixtures/stress/perf/static-many.ass',
  'fixtures/stress/perf/timed-many.ass',
  'particles-15000',
];
const perfEnv = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
const backends = (['canvas2d', 'webgl2', 'webgpu'] as const).filter(
  (b) => !perfEnv['VITE_PERF_BACKENDS'] || perfEnv['VITE_PERF_BACKENDS'].split(',').includes(b),
);
const renderer = perfEnv['VITE_PERF_RENDERER'] === 'other' ? 'other' : 'akemisub';
const idleMs = Number(perfEnv['VITE_PERF_IDLE_MS'] ?? 0);
const warmUp = perfEnv['VITE_PERF_WARMUP'] !== '0';
// frames of the ramp, where the code is still cold
const RAMP_FRAMES = 38;

const fontUrl = (file: string): URL =>
  new URL(`../.cache/jassub-tests/test/fixtures/fonts/${file}`, import.meta.url);

const round = (v: number): number => Math.round(v * 100) / 100;
const percentile = (v: number[], p: number): number =>
  round([...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * p))] ?? 0);

// The first Dialogue start in the script, in seconds
function firstStart(text: string): number {
  let first = Number.POSITIVE_INFINITY;
  for (const m of text.matchAll(/^Dialogue: *\d+,(\d+):(\d+):(\d+)\.(\d+),/gm)) {
    const t = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 100;
    first = Math.min(first, t);
  }
  return first;
}

// VITE_PERF_POOL=1 adds raster workers. The default is the layout worker only, one core like JASSUB
const pooled = (import.meta as { env?: { VITE_PERF_POOL?: string } }).env?.VITE_PERF_POOL === '1';

// VITE_PERF_WASM=1 runs the engine with the WebAssembly kernels. The workers are started from a
// wrapper module, because vitest rewrites dynamic imports to a global its own pages define.
const wasm = (import.meta as { env?: { VITE_PERF_WASM?: string } }).env?.VITE_PERF_WASM === '1';
// every worker starts from the wrapper, so both runs load their code the same way
const wrapped = true;
// Vite resolves only literal paths here
const JASSUB_WORKER = new URL('../node_modules/jassub/dist/worker/worker.js', import.meta.url).href;
const WORKER = new URL('../../packages/core/dist/worker/worker.js', import.meta.url).href;
const SUBTITLE_WORKER = new URL(
  '../../packages/core/dist/worker/subtitle-worker.js',
  import.meta.url,
).href;
const KERNELS_URL = new URL('../../packages/wasm-ass/dist/kernels.js', import.meta.url).href;

function shimmed(href: string): string {
  const shim = URL.createObjectURL(
    new Blob(['globalThis.__vitest_browser_runner__ = { wrapDynamicImport: (f) => f() };'], {
      type: 'text/javascript',
    }),
  );
  const source = `import ${JSON.stringify(shim)};
import ${JSON.stringify(href)};`;
  return URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function stepLoop(setTime: (k: number) => void): Promise<void> {
  const start = performance.now();
  for (let k = 0; performance.now() - start < SECONDS * 1000; k++) {
    setTime(k);
    await sleep(Math.max(0, start + (k + 1) * STEP_MS - performance.now()));
  }
}

async function runJassub(text: string, t0: number, fonts: Uint8Array[]): Promise<unknown> {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  canvas.style.cssText = `position:absolute;width:${WIDTH}px;height:${HEIGHT}px`;
  document.body.append(canvas);
  const loader = await commands.readFile(
    'test-suite/node_modules/jassub/dist/wasm/jassub-worker-modern.js',
  );
  // a blob worker cannot resolve the loader's own URL
  const loaderCode = loader.replaceAll('import.meta.url', JSON.stringify(`${location.origin}/`));
  const jassub = new JASSUB({
    canvas,
    subContent: text,
    fonts,
    defaultFont: 'lato',
    workerUrl: meteredWorker(
      `import { ASSRenderer } from ${JSON.stringify(JASSUB_WORKER)};`,
      "meter(ASSRenderer.prototype, '_draw', true);",
    ),
    modernWasmWorkerUrl: URL.createObjectURL(new Blob([loaderCode], { type: 'text/javascript' })),
  });
  await jassub.ready;
  const meta = (k: number) => ({
    mediaTime: t0 + (k * STEP_MS) / 1000,
    width: WIDTH,
    height: HEIGHT,
    expectedDisplayTime: 0,
  });
  await jassub.manualRender(meta(0));
  await jassub.manualRender(meta(0));
  const before = await readMeter();
  let skipped = 0;
  let calls = 0;
  const latencies: number[] = [];
  const pending: Promise<void>[] = [];
  await stepLoop((k) => {
    calls++;
    if (jassub.busy) skipped++;
    const begin = performance.now();
    pending.push(
      jassub.manualRender(meta(k)).then(() => {
        latencies.push(performance.now() - begin);
      }),
    );
  });
  await Promise.all(pending);
  const after = await readMeter();
  if (after.frames === before.frames) throw new Error('the meter saw no frames');
  await jassub.destroy();
  canvas.remove();
  return {
    requested: calls,
    skipped,
    workMs: round(after.workMs - before.workMs),
    frames: after.frames - before.frames,
    lost: calls - (after.frames - before.frames),
    callMeanMs: round(latencies.reduce((a, b) => a + b, 0) / Math.max(1, latencies.length)),
    // with the message round trips, so not comparable with the engine's `totalBusyMs`
    totalCallMs: round(latencies.reduce((a, b) => a + b, 0)),
    callP95Ms: percentile(latencies, 0.95),
  };
}

async function runAkemiSub(
  text: string,
  t0: number,
  fonts: { name: string; data: ArrayBuffer }[],
  backend: (typeof backends)[number],
  workers: Worker[],
  pool: boolean,
): Promise<unknown> {
  const container = document.createElement('div');
  container.style.cssText = `position:relative;width:${WIDTH}px;height:${HEIGHT}px`;
  document.body.append(container);
  const video = document.createElement('video');
  let time = t0;
  Object.defineProperty(video, 'currentTime', { get: () => time });
  Object.defineProperty(video, 'requestVideoFrameCallback', { value: undefined });
  const engine = await SubtitleEngine.create({
    video,
    container,
    defaultFamily: 'Lato',
    backend,
    rasterWorkers: pool ? 'auto' : 0,
    warmUp,
    ...(wasm && { wasmKernels: { module: KERNELS_URL, bytes: wasmAssBytes() } }),
    createWorker: () => {
      const w = new Worker(
        wrapped
          ? meteredWorker(
              `import ${JSON.stringify(WORKER)};
import { SubtitleWorker } from ${JSON.stringify(SUBTITLE_WORKER)};`,
              `meter(SubtitleWorker.prototype, 'renderNow', true);
const { create } = SubtitleWorker;
SubtitleWorker.create = async (...args) => {
  const worker = await create.apply(SubtitleWorker, args);
  meter(worker.sink, 'present', false);
  return worker;
};`,
            )
          : new URL('../../packages/core/dist/worker/worker.js', import.meta.url),
        { type: 'module' },
      );
      workers.push(w);
      return w as unknown as WorkerLike;
    },
    ...(pool && {
      createRasterWorker: () => {
        const w = new Worker(
          wrapped
            ? shimmed(
                new URL('../../packages/core/dist/worker/raster-worker.js', import.meta.url).href,
              )
            : new URL('../../packages/core/dist/worker/raster-worker.js', import.meta.url),
          { type: 'module' },
        );
        workers.push(w);
        return w as unknown as RasterWorkerHandle;
      },
    }),
  });
  await engine.setFonts({ fonts });
  if (idleMs > 0) await sleep(idleMs);
  await engine.select(await engine.load({ text }));
  // the raster workers load their modules after the first frame, which starts them
  if (pool) await sleep(3000);
  const before = await readMeter();
  const statsBefore = engine.stats();
  // Age of what is on screen at each step: the time asked for minus the time of the last frame
  // the worker reported, drawn or unchanged
  let shownMs = t0 * 1000;
  const renders: number[] = [];
  const ramp: number[] = [];
  engine.on('render', (event) => {
    shownMs = event.timeMs;
    if (renders.length < 12) renders.push(round(event.renderMs));
    if (ramp.length < RAMP_FRAMES) ramp.push(event.renderMs);
  });
  const errors: string[] = [];
  engine.on('error', (event) => errors.push(`${event.error.code}: ${event.error.message}`));
  const ages: number[] = [];
  await stepLoop((k) => {
    time = t0 + (k * STEP_MS) / 1000;
    if (k > 4) ages.push(time * 1000 - shownMs);
    video.dispatchEvent(new Event('seeked'));
  });
  await sleep(300);
  const after = await readMeter();
  if (!pool && after.frames === before.frames) throw new Error('the meter saw no frames');
  const s = engine.stats();
  const out = {
    actualBackend: s.backend,
    // the meter does not see the raster workers
    ...(!pool && {
      workMs: round(after.workMs - before.workMs),
      frames: after.frames - before.frames,
    }),
    lost:
      s.framesRequested -
      statsBefore.framesRequested -
      (s.framesDrawn + s.framesUnchanged - statsBefore.framesDrawn - statsBefore.framesUnchanged),
    requested: s.framesRequested,
    drawn: s.framesDrawn,
    unchanged: s.framesUnchanged,
    dropped: s.framesDropped,
    errors: errors.slice(0, 3),
    rasterJobs: s.rasterJobs,
    maxRenderMs: round(s.maxRenderMs),
    cacheMisses: s.cacheMisses,
    restarts: s.workerRestarts,
    firstRenderMs: renders,
    rampMs: round(ramp.reduce((a, b) => a + b, 0)),
    rampFrames: ramp.length,
    gpuBusy: s.framesGpuBusy,
    averageRenderMs: round(s.averageRenderMs),
    averagePresentMs: round(s.averagePresentMs),
    workerBusyMs: round(s.averageRenderMs + s.averagePresentMs),
    // render and draw time of every frame the worker made, drawn or unchanged, over the run
    totalBusyMs: round(
      (s.averageRenderMs + s.averagePresentMs) * (s.framesDrawn + s.framesUnchanged),
    ),
    ageMeanMs: round(ages.reduce((a, b) => a + b, 0) / Math.max(1, ages.length)),
    ageMaxMs: round(Math.max(0, ...ages)),
    kernels: s.kernels.map((k) => `${k.thread}:${k.variant}`),
  };
  engine.destroy();
  container.remove();
  return out;
}

it('frames lost in playback, AkemiSub and JASSUB', async () => {
  const bytes = await Promise.all(
    fontFiles.map(async (name) => new Uint8Array(await (await fetch(fontUrl(name))).arrayBuffer())),
  );
  const fonts = fontFiles.map((name, i) => ({
    name,
    data: (bytes[i] as Uint8Array).slice().buffer,
  }));
  const only = (
    import.meta as { env?: { VITE_PERF_SCRIPT?: string } }
  ).env?.VITE_PERF_SCRIPT?.toLowerCase();
  const workers: Worker[] = [];
  endParkedWorkers();
  const results: Record<string, { jassub?: unknown } & Record<string, unknown>> = {};
  for (const path of scripts.filter((p) => !only || p.toLowerCase().includes(only))) {
    const text =
      path === 'particles-15000' ? particleScript() : await commands.readFile(`test-suite/${path}`);
    const t0 = firstStart(text);
    results[path] = {};
    // A second run in the same page is 20 to 45 percent slower, so each renderer run gets a browser
    if (renderer === 'other') {
      // JASSUB takes the font bytes, so each run gets its own copies
      results[path].jassub = await runJassub(
        text,
        t0,
        bytes.map((b) => b.slice()),
      );
      continue;
    }
    for (const backend of backends) {
      if (backend === 'webgpu' && server.browser === 'firefox') {
        results[path][backend] = 'not available';
        continue;
      }
      results[path][backend] = await runAkemiSub(
        text,
        t0,
        fonts.map((f) => ({ name: f.name, data: f.data.slice(0) })),
        backend,
        workers,
        pooled,
      );
    }
  }
  for (const w of workers) w.terminate();
  await commands.writeFile(
    `test-suite/results/perf/playback-compare-${server.browser}${wasm ? '-wasm' : ''}${pooled ? '-pool' : ''}-${renderer === 'other' ? 'other' : `akemisub-${backends.join('-')}`}.json`,
    `${JSON.stringify({ date: new Date().toISOString(), frame: `${WIDTH}x${HEIGHT}`, seconds: SECONDS, results }, null, 2)}\n`,
  );
}, 900_000);
