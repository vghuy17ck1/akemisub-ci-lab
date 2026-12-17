/// <reference types="vite/client" />
// Browser mode of the stage runner (see stages.ts for the Node CPU mode): each stage fixture is
// rendered to a frame plan, drawn by one render tier and graded against the native libass
// reference with the `compare` metric.
import { CpuRenderer, FontManager, type RenderCanvas, type RenderDevice } from '@akemisub/core';
import refs from '../fixtures/stages/refs.json' with { type: 'json' };
import manifest from '../fixtures/stages/stages.json' with { type: 'json' };
import { compareImages, fromOpaqueRgb8, fromStraightRgba8, type Grade } from './compare.ts';
import { readBack, scratchCanvas, waitReady } from './gpu-compare.ts';

const files = import.meta.glob(
  ['../fixtures/stages/*.ass', '../fixtures/stages/*.png', '../fonts/files/*', '../.cache/fonts/*'],
  { query: '?url', import: 'default', eager: true },
) as Record<string, string>;

export interface StageGrade {
  readonly name: string;
  readonly timeMs: number;
  readonly grade: Grade;
  readonly maxError: number;
  readonly diffPixels: number;
}

const urlOf = (path: string): string => {
  const url = files[path];
  if (!url) throw new Error(`${path} is not served to the browser`);
  return url;
};

const frameName = (name: string, timeMs: number): string =>
  `../fixtures/stages/${name}-${String(timeMs).padStart(4, '0')}.png`;

export async function referencePixels(name: string, timeMs: number): Promise<ImageData> {
  const blob = await (await fetch(urlOf(frameName(name, timeMs)))).blob();
  const bitmap = await createImageBitmap(blob, {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  const canvas = scratchCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
  ctx.drawImage(bitmap, 0, 0);
  return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
}

// A frame over black, as ffmpeg's `ass` filter writes it
function overBlack(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0, o = 0; i < rgba.length; i += 4, o += 3) {
    const a = rgba[i + 3] as number;
    for (let k = 0; k < 3; k++) rgb[o + k] = Math.round(((rgba[i + k] as number) * a) / 255);
  }
  return rgb;
}

const fontCache = new Map<string, Uint8Array>();

/** The font files of a stage, by the names refs.json gives. */
export function stageFonts(
  names: readonly string[],
): Promise<{ name: string; data: Uint8Array }[]> {
  return Promise.all(
    names.map(async (name) => {
      let data = fontCache.get(name);
      if (!data) {
        const url = files[`../fonts/files/${name}`] ?? urlOf(`../.cache/fonts/${name}`);
        data = new Uint8Array(await (await fetch(url)).arrayBuffer());
        fontCache.set(name, data);
      }
      return { name, data };
    }),
  );
}

export async function stageScript(name: string): Promise<string> {
  return (await fetch(urlOf(`../fixtures/stages/${name}.ass`))).text();
}

/** Size, fonts and times of each stage. */
export const stageCases = refs.cases;

/** Names of the stages in feature order. */
export const stageNames = (): readonly string[] => manifest.stages.map((s) => s.name);

/**
 * Draws every stage frame with a device made by `make` and grades it. `make` returns null when the
 * tier is not available here.
 */
export async function gradeStagesOnDevice(
  make: (canvas: RenderCanvas) => Promise<RenderDevice | null>,
  include: (name: string) => boolean = () => true,
): Promise<readonly StageGrade[] | null> {
  const results: StageGrade[] = [];
  // One device for all stages: starting a WebGPU device for each of them takes most of the time
  const first = Object.values(refs.cases)[0];
  const canvas = scratchCanvas(first?.width ?? 1, first?.height ?? 1);
  const device = await make(canvas);
  if (!device) return null;
  try {
    for (const [name, refCase] of Object.entries(refs.cases)) {
      if (!include(name)) continue;
      const { width, height } = refCase;
      const fonts = await FontManager.create({});
      await fonts.addFonts([...(await stageFonts(refCase.fonts))]);
      const script = await stageScript(name);
      const renderer = new CpuRenderer({ fonts, script, width, height });
      device.resize(width, height);
      for (const timeMs of refCase.timesMs) {
        const plan = await renderer.render(timeMs);
        await waitReady(device);
        device.present(plan);
        const shown = await readBack(canvas, width, height);
        const reference = await referencePixels(name, timeMs);
        const result = compareImages(
          fromStraightRgba8(width, height, new Uint8Array(reference.data.buffer)),
          fromOpaqueRgb8(width, height, overBlack(shown, width, height)),
        );
        results.push({
          name,
          timeMs,
          grade: result.grade,
          maxError: result.maxError,
          diffPixels: result.diffPixels,
        });
      }
    }
  } finally {
    device.destroy();
  }
  return results;
}
