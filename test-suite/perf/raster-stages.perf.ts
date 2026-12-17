// Where a CPU frame spends its time: bitmap construction (rasterizing), composite construction
// (combine, blur, shadow) and the rest (layout, shaping, image list). Decides if a raster worker
// pool can help. Writes test-suite/results/perf/raster-stages-<browser>.json.
// Run: pnpm exec vitest run --project perf test-suite/perf/raster-stages.perf.ts
import {
  BitmapCache,
  BitmapFilter,
  CompositeCache,
  CpuRenderer,
  FontManager,
  parseAss,
  Rasterizer,
} from '@akemisub/core';
import { expect, it } from 'vitest';
import { commands, server } from 'vitest/browser';
import { particleScript } from '../src/particle-script.ts';

const WIDTH = 1920;
const HEIGHT = 1080;
const FRAMES = 120;
const FRAME_MS = 1000 / 24;

const fontFiles = ['Lato-Regular.ttf', 'Roboto.ttf', 'Arial.ttf', 'GandhiSans-Bold.otf'];

const scripts = [
  'fixtures/stress/own/animated-blur.ass',
  'fixtures/stress/perf/collisions-1000.ass',
  'fixtures/stress/perf/dense-blur.ass',
  'fixtures/stress/perf/long-text.ass',
  'fixtures/stress/perf/many-fonts.ass',
  'fixtures/stress/perf/static-many.ass',
  '.cache/jassub-tests/test/fixtures/subtitles/Kusriya S2 OP1v3.ass',
  '.cache/jassub-tests/test/fixtures/subtitles/beastars.ass',
  'particles-15000',
];

type Construct = (...args: unknown[]) => unknown;

// Times a private method of a class by wrapping it on the prototype.
function timeMethod(proto: object, name: string): { total: () => number; reset: () => void } {
  const target = proto as Record<string, Construct>;
  const original = target[name] as Construct;
  let total = 0;
  target[name] = function (this: unknown, ...args: unknown[]) {
    const start = performance.now();
    const result = original.apply(this, args);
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

const fontUrl = (file: string): URL =>
  new URL(`../.cache/jassub-tests/test/fixtures/fonts/${file}`, import.meta.url);

it.runIf(server.browser === 'chromium')('splits CPU frame time by stage', async () => {
  const fonts = await FontManager.create({ defaultFamily: 'Lato' });
  await fonts.addFonts(
    await Promise.all(
      fontFiles.map(async (name) => ({
        name,
        data: new Uint8Array(await (await fetch(fontUrl(name))).arrayBuffer()),
      })),
    ),
  );
  const raster = timeMethod(BitmapCache.prototype, 'construct');
  const composite = timeMethod(CompositeCache.prototype, 'construct');
  const flatten = timeMethod(Rasterizer.prototype, 'setOutline');
  const fill = timeMethod(Rasterizer.prototype, 'fill');
  const blur = timeMethod(BitmapFilter.prototype, 'synthBlur');

  const results: Record<string, unknown> = {};
  for (const path of scripts) {
    const text =
      path === 'particles-15000' ? particleScript() : await commands.readFile(`test-suite/${path}`);
    const track = parseAss(text);
    let t0 = Number.POSITIVE_INFINITY;
    for (let i = 0; i < track.events.count; i++) t0 = Math.min(t0, track.events.start[i] as number);
    const cpu = new CpuRenderer({ fonts, script: text, width: WIDTH, height: HEIGHT });
    const frameMs: number[] = [];
    const rasterMs: number[] = [];
    const compositeMs: number[] = [];
    const flattenMs: number[] = [];
    const fillMs: number[] = [];
    const blurMs: number[] = [];
    for (let k = 0; k < FRAMES; k++) {
      raster.reset();
      flatten.reset();
      fill.reset();
      blur.reset();
      composite.reset();
      const start = performance.now();
      await cpu.render(Math.round(t0 + 100 + k * FRAME_MS));
      frameMs.push(performance.now() - start);
      rasterMs.push(raster.total());
      compositeMs.push(composite.total());
      flattenMs.push(flatten.total());
      fillMs.push(fill.total());
      blurMs.push(blur.total());
    }
    const mean = (v: number[]): number =>
      Math.round((v.reduce((a, b) => a + b, 0) / FRAMES) * 100) / 100;
    const sum = (v: number[]): number => v.reduce((x, y) => x + y, 0);
    // the values of `v` at the frames with the longest `frameMs`
    const slowest = (v: number[], by: number[]): number[] =>
      by
        .map((ms, i) => ({ ms, i }))
        .sort((x, y) => y.ms - x.ms)
        .slice(0, Math.ceil(FRAMES * 0.05))
        .map(({ i }) => v[i] as number);
    const p95 = (v: number[]): number =>
      Math.round(([...v].sort((a, b) => a - b)[Math.floor(FRAMES * 0.95)] ?? 0) * 100) / 100;
    results[path] = {
      meanFrameMs: mean(frameMs),
      p95FrameMs: p95(frameMs),
      meanRasterMs: mean(rasterMs),
      meanCompositeMs: mean(compositeMs),
      meanFlattenMs: mean(flattenMs),
      meanFillMs: mean(fillMs),
      meanBlurMs: mean(blurMs),
      // blur and e (synthBlur) as a share of all frame time, and of the slowest 5 percent of frames
      blurShareOfMean: Math.round((100 * sum(blurMs)) / sum(frameMs)),
      blurShareOfSlowFrames: Math.round(
        (100 * sum(slowest(blurMs, frameMs))) / sum(slowest(frameMs, frameMs)),
      ),
      p95RasterPlusComposite: p95(rasterMs.map((v, i) => v + (compositeMs[i] ?? 0))),
    };
  }
  await commands.writeFile(
    `test-suite/results/perf/raster-stages-${server.browser}.json`,
    `${JSON.stringify({ date: new Date().toISOString(), frame: `${WIDTH}x${HEIGHT}`, results }, null, 2)}\n`,
  );
  expect(Object.keys(results)).toHaveLength(scripts.length);
});
