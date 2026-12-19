// ass_composite_construct: combines glyph bitmaps of a run and filters the result. The same code
// runs on the layout thread and in raster workers.
import { Bitmap } from './bitmap.js';
import { BitmapFilter } from './bitmap-filter.js';
import { BlurGrowth, GaussianBlur, restoreBlur } from './blur.js';
import { FILTER_BORDER_STYLE_3, FILTER_FILL_IN_BORDER, FILTER_FILL_IN_SHADOW, FILTER_GPU, FILTER_NONZERO_BORDER, FILTER_NONZERO_SHADOW, } from './filter.js';
export class CompositeBuilder {
    filter = new BitmapFilter();
    gaussian = new GaussianBlur();
    growth = new BlurGrowth();
    mask = null;
    blurR2x = 0;
    blurR2y = 0;
    setBlurKernel(kernel) {
        this.filter.setBlurKernel(kernel);
    }
    setMaskKernel(kernel) {
        this.mask = kernel;
        this.filter.setMaskKernel(kernel);
    }
    // ass_composite_construct
    /** @frameLoop */
    build(e, refs, start, count) {
        const bord = CompositeBuilder.bePadding(e.be);
        const flags = e.flags;
        // a GPU composite keeps the combined masks and the GPU does the rest
        const gpu = (flags & FILTER_GPU) !== 0;
        // A run of one glyph without be padding is blurred straight from the glyph bitmap, which saves
        // the copy that the blur would grow and drop.
        this.blurR2x = restoreBlur(e.blurX);
        this.blurR2y = restoreBlur(e.blurY);
        const blurs = !gpu && (this.blurR2x > 0.001 || this.blurR2y > 0.001);
        const blurredBm = this.combine(e.bm, refs.bm, refs.posX, refs.posY, start, count, bord, blurs && (!(flags & FILTER_NONZERO_BORDER) || (flags & FILTER_BORDER_STYLE_3) !== 0));
        const blurredBmO = this.combine(e.bmO, refs.bmO, refs.posOX, refs.posOY, start, count, bord, blurs);
        if (gpu)
            return;
        this.applyFilters(e, e.bm, e.bmO, e.bmS, blurredBm, blurredBmO);
    }
    /**
     * The filter chain of ass_composite_construct on masks that were just combined: blur and e,
     * fix_outline, the shadow copy and its shift. Row padding of the masks must be zero.
     * @frameLoop
     */
    // setFilteredGeometry and the filter jobs of WebGpuFilterJobs follow these branches, keep them in step
    applyFilters(e, bm, bmO, bmS, blurredBm = false, blurredBmO = false) {
        const flags = e.flags;
        const r2x = restoreBlur(e.blurX);
        const r2y = restoreBlur(e.blurY);
        if (!blurredBm && (!(flags & FILTER_NONZERO_BORDER) || flags & FILTER_BORDER_STYLE_3)) {
            this.filter.synthBlur(bm, e.be, r2x, r2y);
        }
        if (!blurredBmO && bmO !== Bitmap.NONE)
            this.filter.synthBlur(bmO, e.be, r2x, r2y);
        if (!(flags & FILTER_FILL_IN_BORDER) && !(flags & FILTER_FILL_IN_SHADOW)) {
            this.filter.fix(bm, bmO);
        }
        if (flags & FILTER_NONZERO_SHADOW) {
            if (flags & FILTER_NONZERO_BORDER) {
                bmS.copyFrom(bmO);
                if (flags & FILTER_FILL_IN_BORDER && !(flags & FILTER_FILL_IN_SHADOW)) {
                    this.filter.fix(bm, bmS);
                }
                bmS.left += e.shadowX >> 6;
                bmS.top += e.shadowY >> 6;
                this.filter.shift(bmS, e.shadowX & 63, e.shadowY & 63);
            }
            else {
                const from = flags & FILTER_BORDER_STYLE_3 ? bmO : bm;
                this.filter.copyShift(bmS, from, e.shadowX & 63, e.shadowY & 63);
                if (flags & FILTER_BORDER_STYLE_3 && bmO !== Bitmap.NONE)
                    bmO.copyFrom(Bitmap.NONE);
                // '>>' rounds toward negative infinity and '&' gives the matching remainder
                bmS.left += e.shadowX >> 6;
                bmS.top += e.shadowY >> 6;
            }
        }
        if (flags & FILTER_FILL_IN_SHADOW && !(flags & FILTER_FILL_IN_BORDER)) {
            this.filter.fix(bm, bmO);
        }
    }
    /**
     * Sets the size, origin and stride of the filtered masks of a GPU composite from its combined
     * masks, the same values `applyFilters` gives the pixels. No pixels are made.
     * @frameLoop
     */
    // follows the branches of applyFilters, keep them in step
    setFilteredGeometry(e) {
        const flags = e.flags;
        const r2x = restoreBlur(e.blurX);
        const r2y = restoreBlur(e.blurY);
        const blurred = r2x > 0.001 || r2y > 0.001;
        this.copyGeometry(e.fbm, e.bm, blurred && (!(flags & FILTER_NONZERO_BORDER) || (flags & FILTER_BORDER_STYLE_3) !== 0), r2x, r2y);
        this.copyGeometry(e.fbmO, e.bmO, blurred, r2x, r2y);
        const s = e.fbmS;
        if (flags & FILTER_NONZERO_SHADOW) {
            if (flags & FILTER_NONZERO_BORDER) {
                CompositeBuilder.copySize(s, e.fbmO);
            }
            else if (flags & FILTER_BORDER_STYLE_3) {
                CompositeBuilder.copySize(s, e.fbmO);
                CompositeBuilder.copySize(e.fbmO, Bitmap.NONE);
            }
            else {
                CompositeBuilder.copySize(s, e.fbm);
            }
            // '>>' rounds toward negative infinity
            s.left += e.shadowX >> 6;
            s.top += e.shadowY >> 6;
        }
        else {
            CompositeBuilder.copySize(s, Bitmap.NONE);
        }
    }
    /**
     * The CPU filters on copies of the combined masks of a GPU composite, for a vector clip, a
     * test or a device that has no GPU filters. Kept on the entry.
     * @frameLoop
     */
    cpuMasks(e) {
        let out = e.cpuMasks;
        if (out)
            return out;
        // frame-loop-ignore: made once per composite that needs CPU pixels
        out = { bm: new Bitmap(), bmO: new Bitmap(), bmS: new Bitmap() };
        out.bm.copyFrom(e.bm);
        out.bmO.copyFrom(e.bmO);
        this.applyFilters(e, out.bm, out.bmO, out.bmS);
        e.cpuMasks = out;
        return out;
    }
    /** @frameLoop */
    copyGeometry(dst, src, blur, r2x, r2y) {
        if (dst === Bitmap.NONE)
            return;
        CompositeBuilder.copySize(dst, src);
        if (!blur || src.w === 0 || src.h === 0)
            return;
        if (!this.gaussian.growth(src.w, src.h, r2x, r2y, this.growth))
            return;
        dst.left -= this.growth.dx;
        dst.top -= this.growth.dy;
        dst.setSize(this.growth.w, this.growth.h);
    }
    /** Copies size and origin like `Bitmap.copyFrom` does, but not the pixels. @frameLoop */
    static copySize(dst, src) {
        if (dst === Bitmap.NONE)
            return;
        const empty = src.w === 0 && src.h === 0;
        dst.left = empty ? 0 : src.left;
        dst.top = empty ? 0 : src.top;
        dst.setSize(src.w, src.h);
    }
    /**
     * With `blurSingle`, a run of one glyph is blurred into `dst` and the result is true.
     * @frameLoop
     */
    combine(dst, bms, posX, posY, start, count, bord, blurSingle) {
        if (dst === Bitmap.NONE)
            return false;
        dst.w = 0;
        dst.h = 0;
        // rectangle_reset / rectangle_combine
        let x0 = 0x7fffffff;
        let y0 = 0x7fffffff;
        let x1 = -0x80000000;
        let y1 = -0x80000000;
        let n = 0;
        let last = -1;
        for (let i = start; i < start + count; i++) {
            const src = bms[i]?.bitmap;
            if (!src?.w)
                continue;
            const x = posX[i] + src.left;
            const y = posY[i] + src.top;
            if (x < x0)
                x0 = x;
            if (y < y0)
                y0 = y;
            if (x + src.w > x1)
                x1 = x + src.w;
            if (y + src.h > y1)
                y1 = y + src.h;
            last = i;
            n++;
        }
        if (!n)
            return false;
        if (!bord && n === 1) {
            const src = bms[last].bitmap;
            if (blurSingle && src.h > 0) {
                dst.left = src.left + posX[last];
                dst.top = src.top + posY[last];
                if (this.filter.blurFrom(dst, src, this.blurR2x, this.blurR2y))
                    return true;
            }
            dst.copyFrom(src);
            dst.left += posX[last];
            dst.top += posY[last];
            return false;
        }
        const mask = this.mask;
        // the mask kernel gives the whole destination, the loop below adds into zeros
        if (!dst.ensure(x1 - x0 + 2 * bord, y1 - y0 + 2 * bord, false)) {
            dst.w = 0;
            dst.h = 0;
            return false;
        }
        dst.left = x0 - bord;
        dst.top = y0 - bord;
        const out = dst.buffer;
        if (mask?.addTo && mask.holds?.(out)) {
            // the destination and the glyph masks are blocks of the kernel memory: add in place
            out.fill(0, 0, dst.stride * dst.h);
            for (let i = start; i < start + count; i++) {
                const src = bms[i]?.bitmap;
                if (!src?.w)
                    continue;
                const x = posX[i] + src.left - dst.left;
                const y = posY[i] + src.top - dst.top;
                if (!mask.addTo(out, dst.stride, x, y, src.buffer, src.stride, src.w, src.h)) {
                    CompositeBuilder.addBitmap(out, dst.stride, src, x, y);
                }
            }
            return false;
        }
        if (mask) {
            let srcMax = 0;
            for (let i = start; i < start + count; i++) {
                const src = bms[i]?.bitmap;
                if (src?.w)
                    srcMax = Math.max(srcMax, src.stride * src.h);
            }
            if (mask.begin(dst.stride, dst.h, srcMax)) {
                for (let i = start; i < start + count; i++) {
                    const src = bms[i]?.bitmap;
                    if (!src?.w)
                        continue;
                    const x = posX[i] + src.left - dst.left;
                    const y = posY[i] + src.top - dst.top;
                    mask.add(src.buffer, src.stride, src.w, src.h, x, y);
                }
                mask.finish(out);
                return false;
            }
        }
        out.fill(0, 0, dst.stride * dst.h);
        for (let i = start; i < start + count; i++) {
            const src = bms[i]?.bitmap;
            if (!src?.w)
                continue;
            const x = posX[i] + src.left - dst.left;
            const y = posY[i] + src.top - dst.top;
            CompositeBuilder.addBitmap(out, dst.stride, src, x, y);
        }
        return false;
    }
    // add_bitmaps: saturating sum
    /** @frameLoop */
    static addBitmap(out, stride, src, x, y) {
        const buf = src.buffer;
        for (let r = 0; r < src.h; r++) {
            let d = (y + r) * stride + x;
            let s = r * src.stride;
            for (let c = 0; c < src.w; c++, d++, s++) {
                const v = out[d] + buf[s];
                out[d] = v > 255 ? 255 : v;
            }
        }
    }
    /** ass_be_padding @frameLoop */
    static bePadding(be) {
        if (be <= 3)
            return be;
        if (be <= 7)
            return 4;
        return 5;
    }
}
