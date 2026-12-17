// Lab-only evidence for failing GPU frame comparisons. export.sh hooks it into the GPU tests.
import { expect } from 'vitest';
import { commands } from 'vitest/browser';
import { compare } from './gpu-compare.ts';

async function pngBase64(rgba: Uint8ClampedArray, width: number, height: number): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('toBlob gave no PNG');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

/** On a differing frame: logs the stale-frame counts and writes the expected and actual PNGs. */
export async function labFrameProbe(
  frame: number | string,
  width: number,
  height: number,
  actual: Uint8ClampedArray,
  expected: Uint8ClampedArray,
  previous?: Uint8ClampedArray,
): Promise<void> {
  const now = compare(actual, expected).differing;
  if (now === 0) return;
  if (previous) {
    console.log(`PROBE stale frame=${frame} vsN=${now} vsPrev=${compare(actual, previous).differing}`);
  }
  const test = (expect.getState().currentTestName ?? 'test')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .slice(0, 120);
  try {
    for (const [kind, data] of [
      ['expected', expected],
      ['actual', actual],
    ] as const) {
      await commands.writeFile(
        `test-suite/results/frames/${test}-${frame}-${kind}.png`,
        await pngBase64(data, width, height),
        'base64',
      );
    }
  } catch (error) {
    console.log(`PROBE frame png failed: ${String(error)}`);
  }
}
