// Glyph bitmaps combined per run: libass ass_render.c render_and_combine_glyphs and
// get_bitmap_glyph. Screen positions are already set by layout (screenPositions).
import { lrint } from '@akemisub/text';
import { applyFade } from '../ass/tags/math.js';
import { EF_KARAOKE_KF, EF_KARAOKE_KO } from '../ass/tags/state.js';
import { OUTLINE_MAX } from '../geometry/outline.js';
import { calcTransformMatrix, computeBorderStrokeParams, quantizeTransform, TransformParams, updateMinTransformedX, } from '../geometry/transform.js';
import { Bitmap } from './bitmap.js';
import { BlurGrowth, GaussianBlur, restoreBlur } from './blur.js';
import { CompositeBuilder } from './composite-builder.js';
import { BitmapRefList, FilterDesc, } from './composite-cache.js';
import { FILTER_BORDER_STYLE_3, FILTER_FILL_IN_BORDER, FILTER_FILL_IN_SHADOW, FILTER_GPU, FILTER_NONZERO_BORDER, FILTER_NONZERO_SHADOW, QuantizedBlur, quantizeBlur, } from './filter.js';
const INT_MAX = 0x7fffffff;
const BLUR_RADIUS_SCALE = 2 / Math.sqrt(Math.log(256));
/** libass CombinedBitmapInfo for every run of one event. */
export class CombinedRuns {
    count = 0;
    capacity;
    c0;
    c1;
    c2;
    c3;
    effectType;
    effectTiming;
    leftmostX;
    x;
    y;
    refStart;
    refCount;
    filters;
    /** Fill and border masks of each run, null when the run has no bitmaps. */
    images;
    refs = new BitmapRefList();
    constructor(capacity = 1) {
        this.capacity = capacity;
        this.c0 = new Uint32Array(capacity);
        this.c1 = new Uint32Array(capacity);
        this.c2 = new Uint32Array(capacity);
        this.c3 = new Uint32Array(capacity);
        this.effectType = new Int32Array(capacity);
        this.effectTiming = new Int32Array(capacity);
        this.leftmostX = new Int32Array(capacity);
        this.x = new Int32Array(capacity);
        this.y = new Int32Array(capacity);
        this.refStart = new Int32Array(capacity);
        this.refCount = new Int32Array(capacity);
        this.filters = [];
        this.images = [];
        for (let i = 0; i < capacity; i++) {
            this.filters.push(new FilterDesc());
            this.images.push(null);
        }
    }
    /** @frameLoop */
    addRun() {
        // frame-loop-ignore: grows once per new maximum run count
        if (this.count === this.capacity)
            this.grow(2 * this.capacity);
        return this.count++;
    }
    grow(cap) {
        const u32 = CombinedRuns.growU32;
        const i32 = CombinedRuns.growI32;
        this.c0 = u32(this.c0, cap);
        this.c1 = u32(this.c1, cap);
        this.c2 = u32(this.c2, cap);
        this.c3 = u32(this.c3, cap);
        this.effectType = i32(this.effectType, cap);
        this.effectTiming = i32(this.effectTiming, cap);
        this.leftmostX = i32(this.leftmostX, cap);
        this.x = i32(this.x, cap);
        this.y = i32(this.y, cap);
        this.refStart = i32(this.refStart, cap);
        this.refCount = i32(this.refCount, cap);
        for (let i = this.capacity; i < cap; i++) {
            this.filters.push(new FilterDesc());
            this.images.push(null);
        }
        this.capacity = cap;
    }
    static growU32(a, cap) {
        const b = new Uint32Array(cap);
        b.set(a);
        return b;
    }
    static growI32(a, cap) {
        const b = new Int32Array(cap);
        b.set(a);
        return b;
    }
}
/**
 * Caches and scratch shared by every event of a renderer. Bitmaps are keyed by outline id, so
 * `bitmaps` must only ever see outlines from `outlines`.
 */
export class GlyphRasterContext {
    rasterizer;
    outlines;
    bitmaps;
    composites;
    /** Make composites unfiltered, for a device whose GPU filters them. Set before a frame. */
    deferFilters = false;
    /** Skips runs that no pixel of the frame can show. Turn off to compare with drawing all of them. */
    cullOffscreen = true;
    /** @internal Test hook: false computes the cull blur and the glyph matrix afresh every time. */
    reuseCull = true;
    // Pixels added to the ink bounds of a run: masks are cut to tiles of up to 32 pixels
    static CULL_SLACK = 40;
    params = new TransformParams();
    blur = new QuantizedBlur();
    cullBlur = new GaussianBlur();
    cullGrowth = new BlurGrowth();
    // Result of getBitmapGlyph.
    bm = null;
    bmO = null;
    // the quantized blur of the last blur value and scales: events of a script repeat them
    qBlur = Number.NaN;
    qScaleX = 0;
    qScaleY = 0;
    qValueX = 0;
    qValueY = 0;
    qMaskX = 0;
    qMaskY = 0;
    qPadW = 0;
    qPadH = 0;
    qGrowthOk = false;
    // the glyph whose matrix `runReachesFrame` just made in params, for getBitmapGlyph to reuse
    matrixFor = -1;
    posX = 0;
    posY = 0;
    posOX = 0;
    posOY = 0;
    /** Makes the composites a frame asked for. Call after the last `renderAndCombine` of the frame. @frameLoop */
    resolvePending() {
        this.composites.resolve(this.bitmaps, this.rasterizer);
    }
    constructor(rasterizer, outlines, bitmaps, composites) {
        this.rasterizer = rasterizer;
        this.outlines = outlines;
        this.bitmaps = bitmaps;
        this.composites = composites;
    }
    /**
     * render_and_combine_glyphs up to the composite lookup.
     *
     * @frameLoop
     */
    renderAndCombine(a, s, out) {
        out.count = 0;
        this.matrixFor = -1;
        out.refs.length = 0;
        const refs = out.refs;
        let run = -1;
        let newRun = true;
        for (let i = 0; i < a.length; i++) {
            if (a.startsNewRun[i])
                newRun = true;
            if (a.skip[i])
                continue;
            if (newRun && this.cullOffscreen) {
                const end = GlyphRasterContext.runEnd(a, i);
                if (!this.runReachesFrame(a, s, i, end)) {
                    i = end - 1;
                    continue;
                }
            }
            for (let g = i; g >= 0; g = a.next[g]) {
                const flags = GlyphRasterContext.filterFlags(a, g);
                if (newRun) {
                    run = out.addRun();
                    this.startRun(a, s, g, flags, out, run);
                    this.needOfRun(a, s, g, out.filters[run]);
                    newRun = false;
                }
                const first = out.refCount[run] === 0;
                const leftmost = this.getBitmapGlyph(a, s, g, out.leftmostX[run], first, flags);
                out.leftmostX[run] = leftmost;
                if (!this.bm && !this.bmO)
                    continue;
                refs.add(this.bm, this.bmO, this.posX, this.posY, this.posOX, this.posOY);
                out.refCount[run] = out.refCount[run] + 1;
                if (this.posX < out.x[run])
                    out.x[run] = this.posX;
                if (this.posY < out.y[run])
                    out.y[run] = this.posY;
            }
        }
        this.bitmaps.needWhole();
        for (let r = 0; r < out.count; r++) {
            const count = out.refCount[r];
            out.images[r] = null;
            if (!count)
                continue;
            if (this.bitmaps.hasParts) {
                const from = out.refStart[r];
                GlyphRasterContext.dropTooLarge(refs.bm, refs.posX, refs.posY, from, count);
                GlyphRasterContext.dropTooLarge(refs.bmO, refs.posOX, refs.posOY, from, count);
            }
            if (out.effectType[r] === EF_KARAOKE_KF) {
                const v = out.leftmostX[r] / 64 + (out.effectTiming[r] / 64) * s.parScaleX;
                // lround
                out.effectTiming[r] = v < 0 ? -Math.round(-v) : Math.round(v);
            }
            const start = out.refStart[r];
            const x = out.x[r];
            const y = out.y[r];
            for (let j = start; j < start + count; j++) {
                refs.posX[j] = refs.posX[j] - x;
                refs.posY[j] = refs.posY[j] - y;
                refs.posOX[j] = refs.posOX[j] - x;
                refs.posOY[j] = refs.posOY[j] - y;
            }
            out.images[r] = this.composites.get(out.filters[r], refs, start, count);
        }
    }
    /** @frameLoop */
    static filterFlags(a, g) {
        let flags = 0;
        const c0Alpha = a.c0[g] & 0xff;
        const borderStyle = a.borderStyle[g];
        const effectType = a.effectType[g];
        if (borderStyle === 3)
            flags |= FILTER_BORDER_STYLE_3;
        if (a.borderX[g] || a.borderY[g])
            flags |= FILTER_NONZERO_BORDER;
        if (a.shadowX[g] || a.shadowY[g])
            flags |= FILTER_NONZERO_SHADOW;
        if (flags & FILTER_NONZERO_SHADOW &&
            (effectType === EF_KARAOKE_KF ||
                effectType === EF_KARAOKE_KO ||
                c0Alpha !== 0xff ||
                borderStyle === 3)) {
            flags |= FILTER_FILL_IN_SHADOW;
        }
        if (!(flags & FILTER_NONZERO_BORDER) && !(flags & FILTER_FILL_IN_SHADOW))
            flags &= ~FILTER_NONZERO_SHADOW;
        if ((flags & FILTER_NONZERO_BORDER &&
            c0Alpha === 0 &&
            (a.c1[g] & 0xff) === 0 &&
            a.fade[g] === 0) ||
            borderStyle === 3) {
            flags |= FILTER_FILL_IN_BORDER;
        }
        return flags;
    }
    /** @frameLoop */
    startRun(a, s, g, flags, out, r) {
        const fade = a.fade[g];
        out.c0[r] = applyFade(a.c0[g], fade);
        out.c1[r] = applyFade(a.c1[g], fade);
        out.c2[r] = applyFade(a.c2[g], fade);
        out.c3[r] = applyFade(a.c3[g], fade);
        out.effectType[r] = a.effectType[g];
        out.effectTiming[r] = a.effectTiming[g];
        out.leftmostX[r] = OUTLINE_MAX;
        const filter = out.filters[r];
        filter.be = a.be[g];
        const blur = a.blur[g];
        this.quantizeBlurPair(blur, s);
        filter.blurX = this.qValueX;
        filter.blurY = this.qValueY;
        // An event with a vector clip needs the pixels on the CPU, so its composites stay CPU filtered.
        // Masks without \blur or \be only get a copy and a shift, cheaper on the CPU than a job.
        const blurs = filter.be !== 0 || filter.blurX !== 0 || filter.blurY !== 0;
        filter.flags =
            this.deferFilters && blurs && a.evalBuf.clipDrawingTextId < 0 ? flags | FILTER_GPU : flags;
        const maskX = this.qMaskX;
        const maskY = this.qMaskY;
        if (flags & FILTER_NONZERO_SHADOW) {
            const x = lrint(a.shadowX[g] * s.borderScaleX * 64);
            const y = lrint(a.shadowY[g] * s.borderScaleY * 64);
            filter.shadowX = (x + (maskX >> 1)) & ~maskX;
            filter.shadowY = (y + (maskY >> 1)) & ~maskY;
        }
        else {
            filter.shadowX = 0;
            filter.shadowY = 0;
        }
        out.x[r] = INT_MAX;
        out.y[r] = INT_MAX;
        out.refStart[r] = out.refs.length;
        out.refCount[r] = 0;
    }
    // render_glyph cuts every mask by the frame, so a huge one needs only that part. Blur and \be
    // reach across a mask and an inverse clip rectangle cuts by the screen, so those keep it whole.
    /** @frameLoop */
    needOfRun(a, s, g, f) {
        if (f.blurX || f.blurY || f.be || a.evalBuf.clipMode !== 0 || a.borderStyle[g] === 3) {
            this.bitmaps.needWhole();
            return;
        }
        // the shadow is made from pixels this far away
        const x = (Math.abs(f.shadowX) >> 6) + 2;
        const y = (Math.abs(f.shadowY) >> 6) + 2;
        this.bitmaps.needOnly(-x, -y, s.frameWidth + x, s.frameHeight + y);
    }
    // ass_composite_construct leaves out a mask that does not fit in an int, which parts of huge
    // glyph masks would hide.
    /** @frameLoop */
    static dropTooLarge(bms, posX, posY, start, count) {
        let cut = false;
        for (let i = start; i < start + count; i++)
            if (bms[i]?.whole)
                cut = true;
        if (!cut || count < 2)
            return;
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;
        for (let i = start; i < start + count; i++) {
            const e = bms[i];
            if (!e?.bitmap.w)
                continue;
            const bm = e.bitmap;
            const w = e.whole;
            const x = posX[i];
            const y = posY[i];
            x0 = Math.min(x0, x + (w ? w.xMin : bm.left));
            y0 = Math.min(y0, y + (w ? w.yMin : bm.top));
            x1 = Math.max(x1, x + (w ? w.xMax : bm.left + bm.w));
            y1 = Math.max(y1, y + (w ? w.yMax : bm.top + bm.h));
        }
        if (Bitmap.fits(x1 - x0, y1 - y0))
            return;
        for (let i = start; i < start + count; i++)
            bms[i] = null;
    }
    // The quantized blur and the growth of the cull for a blur value, kept while the value repeats.
    /** @frameLoop */
    quantizeBlurPair(blur, s) {
        if (this.reuseCull &&
            blur === this.qBlur &&
            s.blurScaleX === this.qScaleX &&
            s.blurScaleY === this.qScaleY)
            return;
        quantizeBlur(blur * s.blurScaleX * BLUR_RADIUS_SCALE, this.blur);
        this.qValueX = this.blur.value;
        this.qMaskX = this.blur.shadowMask;
        quantizeBlur(blur * s.blurScaleY * BLUR_RADIUS_SCALE, this.blur);
        this.qValueY = this.blur.value;
        this.qMaskY = this.blur.shadowMask;
        const r2x = restoreBlur(this.qValueX);
        const r2y = restoreBlur(this.qValueY);
        this.qPadW = 0;
        this.qPadH = 0;
        this.qGrowthOk = true;
        if (r2x > 0.001 || r2y > 0.001) {
            const growth = this.cullGrowth;
            if (this.cullBlur.growth(0, 0, r2x, r2y, growth)) {
                this.qPadW = growth.w;
                this.qPadH = growth.h;
            }
            else {
                this.qGrowthOk = false;
            }
        }
        this.qBlur = blur;
        this.qScaleX = s.blurScaleX;
        this.qScaleY = s.blurScaleY;
    }
    // The matrix get_bitmap_glyph starts from, in params.m1, m2 and m.
    /** @frameLoop */
    glyphMatrix(a, s, g) {
        const p = this.params;
        const m1 = p.m1;
        const m2 = p.m2;
        calcTransformMatrix(a.frx[g], a.fry[g], a.frz[g], a.fax[g], a.fay[g], a.scaleX[g], a.scaleY[g], a.shiftX[g], a.shiftY[g], a.asc[g], a.posX[g], a.posY[g], s.blurScaleY, s.parScaleX, m1);
        const trScaleX = a.transformScaleX[g];
        const trScaleY = a.transformScaleY[g];
        const trOffsetY = a.transformOffsetY[g];
        for (let i = 0; i < 9; i += 3) {
            m2[i] = m1[i] * trScaleX;
            m2[i + 1] = m1[i + 1] * trScaleY;
            m2[i + 2] = m1[i + 1] * trOffsetY + m1[i + 2];
        }
        for (let i = 0; i < 9; i++)
            p.m[i] = m2[i];
    }
    /** @frameLoop */
    static runEnd(a, first) {
        let end = first + 1;
        while (end < a.length && !a.startsNewRun[end])
            end++;
        return end;
    }
    // libass cuts every mask by the frame, and by the clip rectangle for \clip, in render_glyph. So a
    // run whose masks lie outside both adds nothing. The bounds are the outline box through the
    // glyph transform, grown by what the filters add. BorderStyle 3, strong perspective and anything
    // else not bounded here count as reaching the frame. The decision is for the whole run
    // because blur crosses glyph edges.
    /** @frameLoop */
    runReachesFrame(a, s, first, end) {
        let x0 = 0;
        let y0 = 0;
        let x1 = s.frameWidth;
        let y1 = s.frameHeight;
        if (a.evalBuf.clipMode === 0) {
            x0 = Math.min(Math.max(a.clipX0, 0), x1);
            y0 = Math.min(Math.max(a.clipY0, 0), y1);
            x1 = Math.min(Math.max(a.clipX1, 0), x1);
            y1 = Math.min(Math.max(a.clipY1, 0), y1);
        }
        // the filters of a run come from its first glyph, as in startRun
        const pad = CompositeBuilder.bePadding(a.be[first]);
        let padX = GlyphRasterContext.CULL_SLACK + pad;
        let padY = GlyphRasterContext.CULL_SLACK + pad;
        const blur = a.blur[first];
        if (blur) {
            this.quantizeBlurPair(blur, s);
            if (!this.qGrowthOk)
                return true;
            padX += this.qPadW;
            padY += this.qPadH;
        }
        // the shadow moves the masks by its offset, to either side
        padX += Math.abs(a.shadowX[first]) * s.borderScaleX + 2;
        padY += Math.abs(a.shadowY[first]) * s.borderScaleY + 2;
        for (let i = first; i < end; i++) {
            if (a.skip[i])
                continue;
            for (let g = i; g >= 0; g = a.next[g]) {
                if (this.glyphReachesFrame(a, s, g, padX, padY, x0, y0, x1, y1))
                    return true;
            }
        }
        this.matrixFor = -1;
        return false;
    }
    /** @frameLoop */
    glyphReachesFrame(a, s, g, padX, padY, x0, y0, x1, y1) {
        const outline = a.outlines[g];
        const symbol = a.symbol[g];
        this.matrixFor = -1;
        // no bitmap at all, see getBitmapGlyph
        if (!outline || symbol === 10 || symbol === 0 || a.skip[g])
            return false;
        if (a.borderStyle[g] === 3)
            return true;
        this.glyphMatrix(a, s, g);
        this.matrixFor = this.reuseCull ? g : -1;
        const m = this.params.m;
        const w = m[8];
        if (!(w > 0) && !(m[6] || m[7]))
            return true;
        const box = outline.cbox;
        let left = box.xMin;
        let top = box.yMin;
        let right = box.xMax;
        let bottom = box.yMax;
        if (a.borderX[g] || a.borderY[g]) {
            const bordX = (64 * s.borderScaleX * a.borderX[g]) /
                a.transformScaleX[g] /
                s.parScaleX;
            const bordY = (64 * s.borderScaleY * a.borderY[g]) / a.transformScaleY[g];
            left -= bordX;
            right += bordX;
            top -= bordY;
            bottom += bordY;
        }
        if (m[6] || m[7]) {
            // quantize_transform keeps its precision down to a 16th of the depth at the centre. Over that
            // depth the box maps to a quad with the projected corners.
            const m6 = m[6];
            const m7 = m[7];
            const centre = w + (m6 * (left + right) + m7 * (top + bottom)) / 2;
            const nearest = w + Math.min(m6 * left, m6 * right) + Math.min(m7 * top, m7 * bottom);
            if (!(nearest > centre / 8))
                return true;
            let lowX = Infinity;
            let lowY = Infinity;
            let highX = -Infinity;
            let highY = -Infinity;
            for (let k = 0; k < 4; k++) {
                const x = k & 1 ? right : left;
                const y = k & 2 ? bottom : top;
                const depth = 64 * (m6 * x + m7 * y + w);
                const px = (m[0] * x + m[1] * y + m[2]) / depth;
                const py = (m[3] * x + m[4] * y + m[5]) / depth;
                lowX = Math.min(lowX, px);
                highX = Math.max(highX, px);
                lowY = Math.min(lowY, py);
                highY = Math.max(highY, py);
            }
            return !(highX + padX < x0 || lowX - padX > x1 || highY + padY < y0 || lowY - padY > y1);
        }
        // without perspective the bounds of the box are at its corners
        const m00 = m[0];
        const m01 = m[1];
        const m10 = m[3];
        const m11 = m[4];
        const scale = 1 / (64 * w);
        const fromX = m00 >= 0 ? m00 * left : m00 * right;
        const toX = m00 >= 0 ? m00 * right : m00 * left;
        const fromY = m01 >= 0 ? m01 * top : m01 * bottom;
        const toY = m01 >= 0 ? m01 * bottom : m01 * top;
        const minX = (m[2] + fromX + fromY) * scale;
        const maxX = (m[2] + toX + toY) * scale;
        const fromX2 = m10 >= 0 ? m10 * left : m10 * right;
        const toX2 = m10 >= 0 ? m10 * right : m10 * left;
        const fromY2 = m11 >= 0 ? m11 * top : m11 * bottom;
        const toY2 = m11 >= 0 ? m11 * bottom : m11 * top;
        const minY = (m[5] + fromX2 + fromY2) * scale;
        const maxY = (m[5] + toX2 + toY2) * scale;
        // a comparison with NaN is false, which keeps the run
        return !(maxX + padX < x0 || minX - padX > x1 || maxY + padY < y0 || minY - padY > y1);
    }
    /**
     * get_bitmap_glyph. Sets bm, bmO and their positions, returns the updated leftmost x.
     *
     * @frameLoop
     */
    getBitmapGlyph(a, s, g, leftmostX, first, flags) {
        this.bm = null;
        this.bmO = null;
        const outline = a.outlines[g];
        const symbol = a.symbol[g];
        if (!outline || symbol === 10 || symbol === 0 || a.skip[g])
            return leftmostX;
        const p = this.params;
        const m1 = p.m1;
        const m2 = p.m2;
        const m = p.m;
        if (this.matrixFor !== g)
            this.glyphMatrix(a, s, g);
        this.matrixFor = -1;
        const trScaleX = a.transformScaleX[g];
        const trScaleY = a.transformScaleY[g];
        let leftmost = leftmostX;
        if (a.effectType[g] === EF_KARAOKE_KF)
            leftmost = updateMinTransformedX(outline.outline0, m, leftmost);
        if (!quantizeTransform(m, outline.cbox, first, p))
            return leftmost;
        const bm = this.bitmaps.get(this.rasterizer, outline, p);
        this.bm = bm.bitmap.w ? bm : null;
        this.posX = p.posX;
        this.posY = p.posY;
        this.posOX = p.posX;
        this.posOY = p.posY;
        let border;
        if (flags & FILTER_BORDER_STYLE_3) {
            if (!(flags & (FILTER_NONZERO_BORDER | FILTER_NONZERO_SHADOW)))
                return leftmost;
            border = this.outlines.boxOutline();
            this.boxMatrix(a, s, g, m1, m);
        }
        else {
            if (!(flags & FILTER_NONZERO_BORDER))
                return leftmost;
            const bordX = (64 * s.borderScaleX * a.borderX[g]) / trScaleX / s.parScaleX;
            const bordY = (64 * s.borderScaleY * a.borderY[g]) / trScaleY;
            if (!computeBorderStrokeParams(m, m2, outline.cbox, bordX, bordY, p))
                return leftmost;
            if (!p.borderX && !p.borderY) {
                this.bmO = this.bm;
                return leftmost;
            }
            // frame-loop-ignore: a hit walks one bucket; a miss strokes the outline once
            border = this.outlines.getBorder(outline, p.borderX, p.borderY, p.scaleOrdX, p.scaleOrdY);
        }
        if (!border?.valid || !quantizeTransform(m, border.cbox, false, p))
            return leftmost;
        const bmO = this.bitmaps.get(this.rasterizer, border, p);
        if (!bmO.bitmap.w) {
            this.posOX = this.posX;
            this.posOY = this.posY;
            return leftmost;
        }
        this.bmO = bmO;
        this.posOX = p.posX;
        this.posOY = p.posY;
        if (!this.bm) {
            this.posX = this.posOX;
            this.posY = this.posOY;
        }
        return leftmost;
    }
    // The BorderStyle 3 box matrix in get_bitmap_glyph, emulating VSFilter's double scaling.
    /** @frameLoop */
    boxMatrix(a, s, g, m1, m) {
        const scaleFix = a.scaleFix[g];
        const origScaleX = a.scaleX[g] * scaleFix;
        const origScaleY = a.scaleY[g] * scaleFix;
        let bordX = ((64 * a.borderX[g] * s.borderScaleX) / s.parScaleX) * origScaleX;
        let bordY = 64 * a.borderY[g] * s.borderScaleY * origScaleY;
        const width = (a.hspacingScaled[g] + a.advanceX[g]) * origScaleX;
        const height = (a.asc[g] + a.desc[g]) * origScaleY;
        // to avoid gaps
        if (bordX < 64)
            bordX = 64;
        if (bordY < 64)
            bordY = 64;
        const scaleX = (width + 2 * bordX) / 64;
        const scaleY = (height + 2 * bordY) / 64;
        const offsetX = -bordX;
        const offsetY = -bordY - a.asc[g];
        for (let i = 0; i < 9; i += 3) {
            m[i] = m1[i] * scaleX;
            m[i + 1] = m1[i + 1] * scaleY;
            m[i + 2] =
                m1[i] * offsetX + m1[i + 1] * offsetY + m1[i + 2];
        }
    }
}
