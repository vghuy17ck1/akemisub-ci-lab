// The JASSUB render helper: libass frames as RGBA in the browser. First it is graded against the
// native references of the stage fixtures, then a GPU tier is graded against it.
import { CpuRenderer, FontManager, WebGl2Device } from '@akemisub/core';
import { describe, expect, it } from 'vitest';
import { server } from 'vitest/browser';
import { blendFfmpegRgb24 } from '../src/blend.ts';
import { libassImages, renderWithLibass } from '../src/browser/jassub-oracle.ts';
import { gradeFrames } from '../src/browser-engine.ts';
import { referencePixels, stageCases, stageFonts, stageScript } from '../src/browser-stages.ts';
import { compareImages, fromOpaqueRgb8, fromStraightRgba8, type Grade } from '../src/compare.ts';
import { readBack, scratchCanvas, waitReady } from '../src/gpu-compare.ts';

const RANK: Record<Grade, number> = { SAME: 0, GOOD: 1, BAD: 2, FAIL: 3 };

// One engine is enough for an oracle; the WASM build is the same in every browser.
describe.runIf(server.browser === 'chromium')('JASSUB render helper', { timeout: 120_000 }, () => {
  it('draws the stage fixtures like native libass', async () => {
    const worst: { name: string; timeMs: number; grade: Grade }[] = [];
    let frames = 0;
    for (const [name, refCase] of Object.entries(stageCases)) {
      const { width, height } = refCase;
      const script = await stageScript(name);
      const fonts = await stageFonts(refCase.fonts);
      for (const timeMs of refCase.timesMs) {
        // blended like ffmpeg's `ass` filter, which made the references
        const frame = new Uint8Array(width * height * 3);
        const images = await libassImages({ script, fonts, width, height, timeMs });
        blendFfmpegRgb24(frame, width, height, images);
        const reference = await referencePixels(name, timeMs);
        const { grade } = compareImages(
          fromStraightRgba8(width, height, new Uint8Array(reference.data.buffer)),
          fromOpaqueRgb8(width, height, frame),
        );
        frames++;
        // JASSUB's libass is not the pinned native build: a hollow fill with a border differs more
        const limit = name === '39-transparent-fill' ? RANK.BAD : RANK.GOOD;
        if (RANK[grade] > limit) worst.push({ name, timeMs, grade });
      }
    }
    expect(frames).toBeGreaterThan(30);
    expect(worst).toEqual([]);
  });

  it('is what a GPU tier is graded against', async () => {
    const canvas = scratchCanvas(640, 360);
    const device = new WebGl2Device(canvas);
    try {
      const refCase = stageCases['00-plain'];
      if (!refCase) throw new Error('no 00-plain stage');
      const { width, height } = refCase;
      const script = await stageScript('00-plain');
      const files = await stageFonts(refCase.fonts);
      const fonts = await FontManager.create({});
      await fonts.addFonts(files);
      const renderer = new CpuRenderer({ fonts, script, width, height });
      device.resize(width, height);
      const timeMs = refCase.timesMs[0] as number;
      const plan = await renderer.render(timeMs);
      await waitReady(device);
      device.present(plan);
      const shown = { width, height, rgba: await readBack(canvas, width, height) };
      const expected = await renderWithLibass({ script, fonts: files, width, height, timeMs });
      const result = gradeFrames(shown, expected);
      expect(result.litPixels).toBeGreaterThan(100);
      expect(RANK[result.grade]).toBeLessThanOrEqual(RANK.GOOD);
    } finally {
      device.destroy();
    }
  });
});
