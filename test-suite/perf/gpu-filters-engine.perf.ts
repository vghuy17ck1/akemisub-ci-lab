// The engine path with and without GPU filters: real worker, WebGPU on the hardware adapter, 1080p.
// The video steps at 24 fps in real time and each frame's time is the worker's render time from
// the engine stats. Runs with raster workers 'auto' and 0, filters off and on. Writes
// test-suite/results/perf/gpu-filters-engine-<browser>.json.
// Run: pnpm exec vitest run --project perf test-suite/perf/gpu-filters-engine.perf.ts
import { endParkedWorkers, SubtitleEngine, type WorkerLike } from '@akemisub/core';
import { it } from 'vitest';
import { commands, server } from 'vitest/browser';

const WIDTH = 1920;
const HEIGHT = 1080;
const SECONDS = 10;
const STEP_MS = 1000 / 24;
const REPEATS = 3;

const fontFiles = ['Lato-Regular.ttf', 'Roboto.ttf', 'Arial.ttf', 'GandhiSans-Bold.otf'];
const scripts = [
  '.cache/jassub-tests/test/fixtures/subtitles/Kusriya S2 OP1v3.ass',
  '.cache/jassub-tests/test/fixtures/subtitles/beastars.ass',
  'fixtures/stress/own/animated-blur.ass',
];

const fontUrl = (file: string): URL =>
  new URL(`../.cache/jassub-tests/test/fixtures/fonts/${file}`, import.meta.url);

const round = (v: number): number => Math.round(v * 100) / 100;
const percentile = (v: number[], p: number): number =>
  round([...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * p))] ?? 0);

function firstStart(text: string): number {
  let first = Number.POSITIVE_INFINITY;
  for (const m of text.matchAll(/^Dialogue: *\d+,(\d+):(\d+):(\d+)\.(\d+),/gm)) {
    const t = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 100;
    first = Math.min(first, t);
  }
  return first;
}

it('GPU filters through the engine', async () => {
  const fonts = await Promise.all(
    fontFiles.map(async (name) => ({
      name,
      data: await (await fetch(fontUrl(name))).arrayBuffer(),
    })),
  );
  const workers: Worker[] = [];
  const results: Record<string, Record<string, unknown>> = {};
  for (const path of scripts) {
    const text = await commands.readFile(`test-suite/${path}`);
    const t0 = firstStart(text);
    results[path] = {};
    for (const rasterWorkers of ['auto', 0] as const) {
      for (const gpuFilters of [false, true]) {
        const runs: Record<string, number>[] = [];
        const frameMs: number[] = [];
        for (let rep = 0; rep < REPEATS; rep++) {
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
            backend: 'webgpu',
            rasterWorkers,
            gpuFilters,
            createWorker: () => {
              const w = new Worker(
                new URL('../../packages/core/dist/worker/worker.js', import.meta.url),
                { type: 'module' },
              );
              workers.push(w);
              return w as unknown as WorkerLike;
            },
          });
          await engine.setFonts({ fonts });
          await engine.select(await engine.load({ text }));
          const start = performance.now();
          let last = engine.stats();
          for (let k = 0; performance.now() - start < SECONDS * 1000; k++) {
            time = t0 + (k * STEP_MS) / 1000;
            video.dispatchEvent(new Event('seeked'));
            const next = start + (k + 1) * STEP_MS;
            await new Promise((r) => setTimeout(r, Math.max(0, next - performance.now())));
            // the render time of the frames drawn since the last look
            const s = engine.stats();
            if (s.framesDrawn > last.framesDrawn) frameMs.push(s.lastRenderMs);
            last = s;
          }
          await new Promise((r) => setTimeout(r, 300));
          const s = engine.stats();
          runs.push({
            drawn: s.framesDrawn,
            dropped: s.framesDropped,
            gpuBusy: s.framesGpuBusy,
            averageRenderMs: round(s.averageRenderMs),
          });
          engine.destroy();
          container.remove();
        }
        (results[path] as Record<string, unknown>)[
          `raster-${rasterWorkers}-gpufilters-${gpuFilters}`
        ] = {
          runs,
          frameP50Ms: percentile(frameMs, 0.5),
          frameP95Ms: percentile(frameMs, 0.95),
          frames: frameMs.length,
        };
      }
    }
  }
  endParkedWorkers();
  for (const w of workers) w.terminate();
  await commands.writeFile(
    `test-suite/results/perf/gpu-filters-engine-${server.browser}.json`,
    `${JSON.stringify({ date: new Date().toISOString(), frame: `${WIDTH}x${HEIGHT}`, seconds: SECONDS, repeats: REPEATS, results }, null, 2)}\n`,
  );
}, 1_800_000);
