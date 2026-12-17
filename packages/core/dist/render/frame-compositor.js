// Blends an image list into premultiplied RGBA with ffmpeg's arithmetic (libavfilter
// vf_subtitles.c overlay_ass_image and drawutils.c ff_blend_mask). Over opaque black the color
// channels equal ffmpeg's output byte for byte.
import { convertColor, IDENTITY_COLOR_MATRIX } from './color-matrix.js';
const ALPHA_ONE = 0x1010101;
const INV_SHIFT = 2 ** -24;
export class FrameCompositor {
    width;
    height;
    /** Premultiplied RGBA, row-major, starting transparent. */
    pixels;
    constructor(width, height) {
        this.width = width;
        this.height = height;
        this.pixels = new Uint8ClampedArray(width * height * 4);
    }
    /** @frameLoop */
    clear() {
        this.pixels.fill(0);
    }
    /**
     * Blends every image over the current pixels. `matrix` converts the colors to the video's
     * matrix (see `colorConversion`); identity by default.
     *
     * @frameLoop
     */
    blend(list, matrix = IDENTITY_COLOR_MATRIX) {
        const identity = matrix === IDENTITY_COLOR_MATRIX;
        const frame = this.pixels;
        for (let i = 0; i < list.count; i++) {
            const dstX = list.dstX[i];
            const dstY = list.dstY[i];
            const w = list.width[i];
            const h = list.height[i];
            const x0 = Math.max(0, dstX);
            const y0 = Math.max(0, dstY);
            const bw = Math.min(this.width, dstX + w) - x0;
            const bh = Math.min(this.height, dstY + h) - y0;
            if (bw <= 0 || bh <= 0)
                continue;
            const color = identity
                ? list.color[i]
                : convertColor(list.color[i], matrix);
            const sr = (color >>> 24) & 255;
            const sg = (color >>> 16) & 255;
            const sb = (color >>> 8) & 255;
            const alpha = Math.floor((0x10307 * (255 - (color & 255)) + 3) / 256);
            const mask = list.buffers[i];
            const stride = list.stride[i];
            const base = list.offset[i];
            for (let y = 0; y < bh; y++) {
                const rowStart = base + (y0 + y - dstY) * stride + (x0 - dstX);
                // masks are mostly empty, so trim the zero bytes at both ends of the row
                let first = 0;
                while (first < bw && mask[rowStart + first] === 0)
                    first++;
                let last = bw;
                while (last > first && mask[rowStart + last - 1] === 0)
                    last--;
                let m = rowStart + first;
                let o = 4 * ((y0 + y) * this.width + x0 + first);
                for (let x = first; x < last; x++, m++, o += 4) {
                    const cover = mask[m];
                    if (!cover)
                        continue;
                    const a = cover * alpha;
                    const keep = ALPHA_ONE - a;
                    frame[o] = ((keep * frame[o] + a * sr) * INV_SHIFT) >>> 0;
                    frame[o + 1] = ((keep * frame[o + 1] + a * sg) * INV_SHIFT) >>> 0;
                    frame[o + 2] = ((keep * frame[o + 2] + a * sb) * INV_SHIFT) >>> 0;
                    frame[o + 3] = ((keep * frame[o + 3] + a * 255) * INV_SHIFT) >>> 0;
                }
            }
        }
    }
    /** Clears a rectangle, which must lie inside the frame. @frameLoop */
    clearRect(x, y, w, h) {
        for (let row = y; row < y + h; row++) {
            const o = 4 * (row * this.width + x);
            this.pixels.fill(0, o, o + 4 * w);
        }
    }
    /**
     * Writes straight (non-premultiplied) RGBA, the format of `ImageData`, for a rectangle of the
     * frame. `out` has the frame's size.
     *
     * @frameLoop
     */
    toStraight(out, x = 0, y = 0, w = this.width, h = this.height) {
        const p = this.pixels;
        for (let row = y; row < y + h; row++) {
            let o = 4 * (row * this.width + x);
            for (let col = 0; col < w; col++, o += 4) {
                const a = p[o + 3];
                if (a === 255) {
                    out[o] = p[o];
                    out[o + 1] = p[o + 1];
                    out[o + 2] = p[o + 2];
                }
                else if (a === 0) {
                    out[o] = 0;
                    out[o + 1] = 0;
                    out[o + 2] = 0;
                }
                else {
                    out[o] = Math.round((p[o] * 255) / a);
                    out[o + 1] = Math.round((p[o + 1] * 255) / a);
                    out[o + 2] = Math.round((p[o + 2] * 255) / a);
                }
                out[o + 3] = a;
            }
        }
    }
}
