// FilterDesc flags (libass ass_cache.h) and blur quantization (ass_render.c quantize_blur).
import { lrint } from '@akemisub/text';
import { frexpExp, POSITION_PRECISION } from '../geometry/transform.js';
export const FILTER_BORDER_STYLE_3 = 0x01;
export const FILTER_NONZERO_BORDER = 0x02;
export const FILTER_NONZERO_SHADOW = 0x04;
export const FILTER_FILL_IN_SHADOW = 0x08;
export const FILTER_FILL_IN_BORDER = 0x10;
/** Not a libass flag: the composite keeps its masks unfiltered and the GPU filters them. */
export const FILTER_GPU = 0x20;
export const BLUR_PRECISION = 1.0 / 256;
/** quantize_blur's second result, read right after the call. */
export class QuantizedBlur {
    value = 0;
    shadowMask = 0;
}
/** @frameLoop */
export function quantizeBlur(radius, out) {
    const scale = (64 * BLUR_PRECISION) / POSITION_PRECISION;
    const r = radius * scale;
    // ord = floor(log2((r + 1) * POSITION_PRECISION)) via frexp of half the value.
    const ord = frexpExp((1 + r) * (POSITION_PRECISION / 2));
    out.shadowMask = ((1 << ord) >>> 0) - 1;
    out.value = lrint(Math.log1p(r) / BLUR_PRECISION);
}
