import type { Image16 } from './compare.ts';
import type { Rgba8 } from './png.ts';

/**
 * Reference, candidate and difference side by side. In the difference panel, equal pixels show
 * the reference dimmed and differing pixels show red, brighter for larger differences.
 */
export function diffImage(reference: Image16, candidate: Image16): Rgba8 {
  const { width: w, height: h } = reference;
  const out = new Uint8Array(3 * w * h * 4);
  const rowStride = 3 * w * 4;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = 4 * (y * w + x);
      const o = y * rowStride + 4 * x;
      let diff = 0;
      for (let k = 0; k < 4; k++) {
        const r = (reference.data[i + k] ?? 0) >> 8;
        const c = (candidate.data[i + k] ?? 0) >> 8;
        // Image16 alpha is inverted (0 = opaque); the panels are opaque.
        out[o + k] = k < 3 ? r : 255;
        out[o + 4 * w + k] = k < 3 ? c : 255;
        diff = Math.max(diff, Math.abs(r - c));
      }
      const d = o + 8 * w;
      if (diff === 0) {
        for (let k = 0; k < 3; k++) out[d + k] = (out[o + k] ?? 0) >> 2;
      } else {
        out[d] = Math.min(255, 64 + 16 * diff);
      }
      out[d + 3] = 255;
    }
  }
  return { width: 3 * w, height: h, data: out };
}
