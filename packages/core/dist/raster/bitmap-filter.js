// Bitmap filters of ass_bitmap.c: ass_synth_blur, ass_fix_outline and ass_shift_bitmap.
import { BoxBlur } from './be-blur.js';
import { GaussianBlur } from './blur.js';
export class BitmapFilter {
    static carry = new Uint8Array(0);
    gaussian = new GaussianBlur();
    mask = null;
    setBlurKernel(kernel) {
        this.gaussian.wasm = kernel;
    }
    setMaskKernel(kernel) {
        this.mask = kernel;
    }
    /** `shiftBitmap`, in WebAssembly when there is a kernel that holds the mask. @frameLoop */
    shift(bm, shiftX, shiftY) {
        if (bm.w === 0 || bm.h === 0)
            return;
        if (this.mask?.shift(bm.buffer, bm.w, bm.h, bm.stride, shiftX, shiftY))
            return;
        BitmapFilter.shiftBitmap(bm, shiftX, shiftY);
    }
    /** `dst.copyFrom(src)` and then `shift(dst)`, in one pass when both masks are kernel blocks. @frameLoop */
    copyShift(dst, src, shiftX, shiftY) {
        if (src.w === 0 || src.h === 0 || !this.mask?.shiftTo) {
            dst.copyFrom(src);
            this.shift(dst, shiftX, shiftY);
            return;
        }
        if (!dst.ensure(src.w, src.h, false))
            return;
        dst.left = src.left;
        dst.top = src.top;
        if (this.mask.shiftTo(dst.buffer, src.buffer, src.w, src.h, src.stride, shiftX, shiftY))
            return;
        // frame-loop-ignore: one view per copy, which then runs at memcpy speed
        dst.buffer.set(src.buffer.subarray(0, src.stride * src.h));
        this.shift(dst, shiftX, shiftY);
    }
    box = new BoxBlur();
    /** @frameLoop */
    synthBlur(bm, be, r2x, r2y) {
        if (bm.w === 0 || bm.h === 0)
            return;
        if (r2x > 0.001 || r2y > 0.001)
            this.gaussian.blur(bm, r2x, r2y);
        if (!be)
            return;
        this.box.blur(bm, be);
    }
    /** The blur of `input` into `bm`, see `GaussianBlur.blurFrom`. @frameLoop */
    blurFrom(bm, input, r2x, r2y) {
        return this.gaussian.blurFrom(bm, input, r2x, r2y);
    }
    /** `fixOutline`, in WebAssembly when both masks are kernel blocks. @frameLoop */
    fix(bmG, bmO) {
        const kernel = this.mask;
        if (kernel?.fixOutlineTo && bmG.w !== 0 && bmG.h !== 0 && bmO.w !== 0 && bmO.h !== 0) {
            const l = Math.max(bmO.left, bmG.left);
            const t = Math.max(bmO.top, bmG.top);
            const r = Math.min(bmO.left + bmO.stride, bmG.left + bmG.stride);
            const b = Math.min(bmO.top + bmO.h, bmG.top + bmG.h);
            const gAt = (t - bmG.top) * bmG.stride + (l - bmG.left);
            const oAt = (t - bmO.top) * bmO.stride + (l - bmO.left);
            const { buffer: g, stride: gs } = bmG;
            if (kernel.fixOutlineTo(g, gAt, gs, bmO.buffer, oAt, bmO.stride, r - l, b - t))
                return;
        }
        BitmapFilter.fixOutline(bmG, bmO);
    }
    /**
     * ass_fix_outline: subtracts half of the fill from the border where they overlap.
     * @frameLoop
     */
    static fixOutline(bmG, bmO) {
        if (bmG.w === 0 || bmG.h === 0 || bmO.w === 0 || bmO.h === 0)
            return;
        const l = Math.max(bmO.left, bmG.left);
        const t = Math.max(bmO.top, bmG.top);
        // libass bounds the columns by stride, not width
        const r = Math.min(bmO.left + bmO.stride, bmG.left + bmG.stride);
        const b = Math.min(bmO.top + bmO.h, bmG.top + bmG.h);
        const g = bmG.buffer;
        const o = bmO.buffer;
        let gi = (t - bmG.top) * bmG.stride + (l - bmG.left);
        let oi = (t - bmO.top) * bmO.stride + (l - bmO.left);
        for (let y = 0; y < b - t; y++) {
            for (let x = 0; x < r - l; x++) {
                const gv = g[gi + x];
                const ov = o[oi + x];
                o[oi + x] = ov > gv ? ov - (gv >> 1) : 0;
            }
            gi += bmG.stride;
            oi += bmO.stride;
        }
    }
    /**
     * ass_shift_bitmap: moves a bitmap by a fraction of a pixel, in 26.6 units.
     * @frameLoop
     */
    static shiftBitmap(bm, shiftX, shiftY) {
        if (bm.w === 0 || bm.h === 0)
            return;
        const { w, h, stride: s, buffer: buf } = bm;
        // libass moves a part b of each pixel to the next one, from the far end. Every step reads
        // original values, so a pixel ends as orig - b(this) + b(previous), and one sweep gives that.
        if (shiftX) {
            for (let y = 0; y < h; y++) {
                let i = y * s;
                let carry = 0;
                const last = i + w - 1;
                for (; i < last; i++) {
                    const o = buf[i];
                    const b = (o * shiftX) >> 6;
                    buf[i] = o - b + carry;
                    carry = b;
                }
                buf[i] = buf[i] + carry;
            }
        }
        if (shiftY) {
            // frame-loop-ignore: grows only when a bitmap is wider than all earlier ones
            if (BitmapFilter.carry.length < w)
                BitmapFilter.carry = new Uint8Array(w);
            const carry = BitmapFilter.carry;
            carry.fill(0, 0, w);
            for (let y = 0; y < h - 1; y++) {
                const row = y * s;
                for (let x = 0; x < w; x++) {
                    const o = buf[row + x];
                    const b = (o * shiftY) >> 6;
                    buf[row + x] = o - b + carry[x];
                    carry[x] = b;
                }
            }
            const row = (h - 1) * s;
            for (let x = 0; x < w; x++)
                buf[row + x] = buf[row + x] + carry[x];
        }
    }
}
