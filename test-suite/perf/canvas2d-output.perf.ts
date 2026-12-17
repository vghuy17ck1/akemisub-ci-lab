// Canvas2D output: putImageData of a composited rectangle against one ImageBitmap per image.
// Run: pnpm exec vitest run --project perf test-suite/perf/canvas2d-output.perf.ts
import { Canvas2dOutput, CpuRenderer, FontManager } from '@akemisub/core';
import { expect, it } from 'vitest';
import { commands, server } from 'vitest/browser';

const WIDTH = 1920;
const HEIGHT = 1080;
const FRAMES = 40;

const median = (v: number[]): number => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0;

it.runIf(server.browser === 'chromium')('compares the two Canvas2D output paths', async () => {
  const fontUrl = new URL(
    '../.cache/jassub-tests/test/fixtures/fonts/Lato-Regular.ttf',
    import.meta.url,
  );
  const data = new Uint8Array(await (await fetch(fontUrl)).arrayBuffer());
  const fonts = await FontManager.create({ defaultFamily: 'Lato' });
  await fonts.addFonts([{ name: 'Lato-Regular.ttf', data }]);

  const report: Record<string, unknown> = {};
  for (const path of [
    'fixtures/perf/dialogue-1080p.ass',
    '.cache/jassub-tests/test/fixtures/subtitles/beastars.ass',
  ]) {
    const text = await commands.readFile(`test-suite/${path}`);
    const renderer = new CpuRenderer({ fonts, script: text, width: WIDTH, height: HEIGHT });
    const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
    const ctx = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
    const output = new Canvas2dOutput(WIDTH, HEIGHT);
    const track = renderer.track;
    let t0 = Number.POSITIVE_INFINITY;
    for (let i = 0; i < track.events.count; i++) t0 = Math.min(t0, track.events.start[i] as number);

    const putTimes: number[] = [];
    const bitmapTimes: number[] = [];
    for (let k = 0; k < FRAMES; k++) {
      const list = await renderer.render(Math.round(t0 + 100 + k * 41.7));
      let start = performance.now();
      output.present(ctx, list);
      await createImageBitmap(canvas, 0, 0, 1, 1);
      putTimes.push(performance.now() - start);

      start = performance.now();
      ctx.clearRect(0, 0, WIDTH, HEIGHT);
      const bitmaps: Promise<ImageBitmap>[] = [];
      for (let i = 0; i < list.count; i++) {
        const w = list.width[i] as number;
        const h = list.height[i] as number;
        const rgba = new Uint8ClampedArray(w * h * 4);
        const color = list.color[i] as number;
        const alpha = 255 - (color & 255);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const o = 4 * (y * w + x);
            const m = (list.buffers[i] as Uint8Array)[
              (list.offset[i] as number) + y * (list.stride[i] as number) + x
            ] as number;
            rgba[o] = (color >>> 24) & 255;
            rgba[o + 1] = (color >>> 16) & 255;
            rgba[o + 2] = (color >>> 8) & 255;
            rgba[o + 3] = Math.round((m * alpha) / 255);
          }
        }
        bitmaps.push(createImageBitmap(new ImageData(rgba, w, h)));
      }
      const done = await Promise.all(bitmaps);
      for (let i = 0; i < done.length; i++) {
        ctx.drawImage(done[i] as ImageBitmap, list.dstX[i] as number, list.dstY[i] as number);
      }
      await createImageBitmap(canvas, 0, 0, 1, 1);
      bitmapTimes.push(performance.now() - start);
    }
    report[path] = { putImageDataMs: median(putTimes), imageBitmapMs: median(bitmapTimes) };
  }
  await commands.writeFile(
    'test-suite/results/perf/canvas2d-output-chromium.json',
    `${JSON.stringify(report, null, 2)}\n`,
  );
  expect(Object.keys(report)).toHaveLength(2);
});
