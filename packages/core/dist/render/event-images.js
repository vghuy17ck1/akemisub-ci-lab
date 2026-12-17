// One event's combined runs as an ASS_Image list: libass ass_render.c render_text, render_glyph,
// render_glyph_i, blend_vector_clip and add_background.
import { applyFade } from '../ass/tags/math.js';
import { EF_KARAOKE, EF_KARAOKE_KF, EF_KARAOKE_KO } from '../ass/tags/state.js';
import { quantizeTransform, TransformParams } from '../geometry/transform.js';
// brk value that keeps a whole bitmap on the first color
const NO_BREAK = 1000000;
const ALIGN = 16;
const OPAQUE_MASK = 255;
/** What the image builder reads of an event's layout, kept after the arena moves on to the next event. */
export class EventImageInput {
    endBorderStyle = 0;
    clipMode = 0;
    clipX0 = 0;
    clipY0 = 0;
    clipX1 = 0;
    clipY1 = 0;
    clipDrawingTextId = -1;
    clipDrawingScale = 0;
    clipDrawingMode = 0;
    endShadowX = 0;
    endShadowY = 0;
    endC3 = 0;
    fade = 0;
    // the event's own scales, which the next event's layout overwrites
    screenScaleX = 1;
    screenScaleY = 1;
    borderScaleX = 1;
    borderScaleY = 1;
    /** @frameLoop */
    capture(a, s) {
        this.screenScaleX = s.screenScaleX;
        this.screenScaleY = s.screenScaleY;
        this.borderScaleX = s.borderScaleX;
        this.borderScaleY = s.borderScaleY;
        const ev = a.evalBuf;
        this.endBorderStyle = ev.endBorderStyle;
        this.clipMode = ev.clipMode;
        this.clipX0 = a.clipX0;
        this.clipY0 = a.clipY0;
        this.clipX1 = a.clipX1;
        this.clipY1 = a.clipY1;
        this.clipDrawingTextId = ev.clipDrawingTextId;
        this.clipDrawingScale = ev.clipDrawingScale;
        this.clipDrawingMode = ev.clipDrawingMode;
        this.endShadowX = ev.endShadowX;
        this.endShadowY = ev.endShadowY;
        this.endC3 = ev.endC3;
        this.fade = ev.fade;
    }
}
export class EventImageBuilder {
    /** The kernel that multiplies masks by a vector clip, or null for TypeScript. */
    maskKernel = null;
    params = new TransformParams();
    clipMatrix = new Float64Array(9);
    // render_glyph state: the event clip in screen pixels and the frame limits
    clipX0 = 0;
    clipY0 = 0;
    clipX1 = 0;
    clipY1 = 0;
    inverse = false;
    frameW = 0;
    frameH = 0;
    // the composite of the mask being added, when the GPU makes its pixels
    owner = null;
    zx = 0;
    zy = 0;
    sx = 0;
    sy = 0;
    /**
     * Appends the images of one event to `out`, in libass order: the BorderStyle 4 box, shadows,
     * borders, then fills.
     *
     * @frameLoop
     */
    addEvent(out, runs, ev, s, raster, getString, box) {
        this.begin(ev, s);
        if (ev.endBorderStyle === 4)
            this.addBackground(out, ev, s, box);
        const start = out.count;
        const n = runs.count;
        for (let r = 0; r < n; r++) {
            const e = runs.images[r];
            const bm = e?.fbmS;
            this.owner = e?.gpu ? e : null;
            if (!bm?.w || ev.endBorderStyle === 4)
                continue;
            this.renderGlyph(out, bm, runs.x[r], runs.y[r], runs.c3[r], 0, NO_BREAK);
        }
        for (let r = 0; r < n; r++) {
            const e = runs.images[r];
            const bm = e?.fbmO;
            this.owner = e?.gpu ? e : null;
            if (!bm?.w)
                continue;
            if (runs.effectType[r] === EF_KARAOKE_KO && runs.effectTiming[r] <= 0)
                continue;
            this.renderGlyph(out, bm, runs.x[r], runs.y[r], runs.c2[r], 0, NO_BREAK);
        }
        for (let r = 0; r < n; r++) {
            const e = runs.images[r];
            const bm = e?.fbm;
            this.owner = e?.gpu ? e : null;
            if (!bm?.w)
                continue;
            const x = runs.x[r];
            const y = runs.y[r];
            const effect = runs.effectType[r];
            const timing = runs.effectTiming[r];
            if (effect === EF_KARAOKE || effect === EF_KARAOKE_KO) {
                const color = timing > 0 ? runs.c0[r] : runs.c1[r];
                this.renderGlyph(out, bm, x, y, color, 0, NO_BREAK);
            }
            else if (effect === EF_KARAOKE_KF) {
                this.renderGlyph(out, bm, x, y, runs.c0[r], runs.c1[r], timing);
            }
            else {
                this.renderGlyph(out, bm, x, y, runs.c0[r], 0, NO_BREAK);
            }
        }
        this.blendVectorClip(out, start, ev, s, raster, getString);
    }
    // The clip and screen limits that render_glyph reads from the render state.
    /** @frameLoop */
    begin(ev, s) {
        this.clipX0 = ev.clipX0;
        this.clipY0 = ev.clipY0;
        this.clipX1 = ev.clipX1;
        this.clipY1 = ev.clipY1;
        this.inverse = ev.clipMode !== 0;
        this.frameW = s.frameWidth;
        this.frameH = s.frameHeight;
        this.zx = Math.trunc(s.x2scrPosScaled(0));
        this.zy = Math.trunc(s.y2scrPos(0));
        this.sx = Math.trunc(s.x2scrPosScaled(s.playResX));
        this.sy = Math.trunc(s.y2scrPos(s.playResY));
    }
    // render_glyph: one mask, split at brk for karaoke and cut by the clip rectangle.
    /** @frameLoop */
    renderGlyph(out, bm, x, y, color, color2, brkAbs) {
        if (this.inverse) {
            this.renderGlyphInverse(out, bm, x, y, color, color2, brkAbs);
            return;
        }
        const dstX = x + bm.left;
        const dstY = y + bm.top;
        let brk = brkAbs - dstX;
        const clipX0 = Math.min(Math.max(this.clipX0, 0), this.frameW);
        const clipY0 = Math.min(Math.max(this.clipY0, 0), this.frameH);
        const clipX1 = Math.min(Math.max(this.clipX1, 0), this.frameW);
        const clipY1 = Math.min(Math.max(this.clipY1, 0), this.frameH);
        let bx0 = 0;
        let by0 = 0;
        let bx1 = bm.w;
        let by1 = bm.h;
        if (dstX - clipX0 < 0)
            bx0 = clipX0 - dstX;
        if (dstY - clipY0 < 0)
            by0 = clipY0 - dstY;
        const right = clipX1 - dstX - bm.w;
        if (right < 0)
            bx1 = bm.w + right;
        const bottom = clipY1 - dstY - bm.h;
        if (bottom < 0)
            by1 = bm.h + bottom;
        if (by0 >= by1 || bx0 >= bx1)
            return;
        if (brk > bx0) {
            if (brk > bx1)
                brk = bx1;
            out.add(bm.buffer, bm.stride * by0 + bx0, bm.stride, brk - bx0, by1 - by0, dstX + bx0, dstY + by0, color, bm.id, bm.w, bm.h, this.owner);
        }
        if (brk < bx1) {
            if (brk < bx0)
                brk = bx0;
            out.add(bm.buffer, bm.stride * by0 + brk, bm.stride, bx1 - brk, by1 - by0, dstX + brk, dstY + by0, color2, bm.id, bm.w, bm.h, this.owner);
        }
    }
    // render_glyph_i: the part of the mask outside the clip rectangle, as up to four boxes.
    /** @frameLoop */
    renderGlyphInverse(out, bm, x, y, color, color2, brkAbs) {
        const dstX = x + bm.left;
        const dstY = y + bm.top;
        const brk = brkAbs - dstX;
        const x0 = 0;
        const y0 = 0;
        const x1 = bm.w;
        const y1 = bm.h;
        const cx0 = this.clipX0 - dstX;
        const cy0 = this.clipY0 - dstY;
        const cx1 = this.clipX1 - dstX;
        const cy1 = this.clipY1 - dstY;
        // left, top, bottom and right strips, invalid ones dropped
        for (let k = 0; k < 4; k++) {
            let rx0;
            let ry0;
            let rx1;
            let ry1;
            if (k === 0) {
                rx0 = x0;
                ry0 = y0;
                rx1 = cx0 > x1 ? x1 : cx0;
                ry1 = y1;
            }
            else if (k === 1) {
                rx0 = cx0 < 0 ? x0 : cx0;
                ry0 = y0;
                rx1 = cx1 > x1 ? x1 : cx1;
                ry1 = cy0 > y1 ? y1 : cy0;
            }
            else if (k === 2) {
                rx0 = cx0 < 0 ? x0 : cx0;
                ry0 = cy1 < 0 ? y0 : cy1;
                rx1 = cx1 > x1 ? x1 : cx1;
                ry1 = y1;
            }
            else {
                rx0 = cx1 < 0 ? x0 : cx1;
                ry0 = y0;
                rx1 = x1;
                ry1 = y1;
            }
            if (!(rx1 > rx0 && ry1 > ry0))
                continue;
            // clip to the screen
            if (rx0 + dstX < this.zx)
                rx0 = this.zx - dstX;
            if (ry0 + dstY < this.zy)
                ry0 = this.zy - dstY;
            if (rx1 + dstX > this.sx)
                rx1 = this.sx - dstX;
            if (ry1 + dstY > this.sy)
                ry1 = this.sy - dstY;
            if (rx1 <= rx0 || ry1 <= ry0)
                continue;
            let lbrk = brk;
            if (lbrk > rx0) {
                if (lbrk > rx1)
                    lbrk = rx1;
                out.add(bm.buffer, ry0 * bm.stride + rx0, bm.stride, lbrk - rx0, ry1 - ry0, dstX + rx0, dstY + ry0, color, bm.id, bm.w, bm.h, this.owner);
            }
            if (lbrk < rx1) {
                if (lbrk < rx0)
                    lbrk = rx0;
                out.add(bm.buffer, ry0 * bm.stride + lbrk, bm.stride, rx1 - lbrk, ry1 - ry0, dstX + lbrk, dstY + ry0, color2, bm.id, bm.w, bm.h, this.owner);
            }
        }
    }
    // blend_vector_clip: multiplies the images from `start` on by a rasterized \clip drawing, or
    // by its inverse for \iclip.
    /** @frameLoop */
    blendVectorClip(out, start, ev, s, raster, getString) {
        if (ev.clipDrawingTextId < 0)
            return;
        // frame-loop-ignore: returns the interned string, nothing is built
        const outline = raster.outlines.getDrawing(getString(ev.clipDrawingTextId));
        if (!outline.valid)
            return;
        // lshiftwrapi(1, clip_drawing_scale - 1)
        const scaleBase = 1 << ((ev.clipDrawingScale - 1) & 31);
        const w = scaleBase > 0 ? 1 / scaleBase : 0;
        const m = this.clipMatrix;
        m.fill(0);
        m[0] = ev.screenScaleX * w;
        m[4] = ev.screenScaleY * w;
        m[8] = 1;
        m[2] = s.leftMargin * 64;
        m[5] = s.topMargin * 64;
        const p = this.params;
        if (!quantizeTransform(m, outline.cbox, true, p))
            return;
        // the images are cut to the frame already
        raster.bitmaps.needOnly(0, 0, s.frameWidth, s.frameHeight);
        const clipEntry = raster.bitmaps.getFilled(raster.rasterizer, outline, p);
        const clip = clipEntry.bitmap;
        raster.bitmaps.needWhole();
        const bx = p.posX + clip.left;
        const by = p.posY + clip.top;
        const bw = clip.w;
        const bh = clip.h;
        const bs = clip.stride;
        const inverse = ev.clipDrawingMode !== 0;
        const kernel = this.maskKernel;
        let spans = null;
        for (let i = start; i < out.count; i++) {
            const ax = out.dstX[i];
            const ay = out.dstY[i];
            const aw = out.width[i];
            const ah = out.height[i];
            const as = out.stride[i];
            const left = ax > bx ? ax : bx;
            const top = ay > by ? ay : by;
            const right = ax + aw < bx + bw ? ax + aw : bx + bw;
            const bottom = ay + ah < by + bh ? ay + ah : by + bh;
            const aleft = left - ax;
            const atop = top - ay;
            const cw = right - left;
            const ch = bottom - top;
            const bleft = left - bx;
            const btop = top - by;
            const apart = ax + aw < bx || ay + ah < by || ax > bx + bw || ay > by + bh || !ch || !cw;
            const src = out.buffers[i];
            const so = out.offset[i];
            if (inverse) {
                if (apart)
                    continue;
                const copy = out.pool.alloc(as * ah + ALIGN, false);
                const bytes = (ah - 1) * as + aw;
                // frame-loop-ignore: one view per copy, which then runs at memcpy speed
                copy.set(src.subarray(so, so + bytes));
                copy.fill(0, bytes);
                // imul_bitmaps: dst * (255 - clip)
                const first = atop * as + aleft;
                if (!kernel?.imulClip?.(copy, first, as, clip.buffer, btop * bs + bleft, bs, cw, ch)) {
                    for (let row = 0; row < ch; row++) {
                        let d = (atop + row) * as + aleft;
                        let c = (btop + row) * bs + bleft;
                        for (let col = 0; col < cw; col++, d++, c++) {
                            copy[d] = (copy[d] * (255 - clip.buffer[c]) + 255) >> 8;
                        }
                    }
                }
                out.buffers[i] = copy;
                out.maskId[i] = 0;
                out.offset[i] = 0;
            }
            else {
                if (apart) {
                    out.width[i] = 0;
                    out.height[i] = 0;
                    out.stride[i] = 0;
                    continue;
                }
                // tight rows, so the upload to the GPU is one copy
                const ns = cw;
                const copy = out.pool.alloc(ns * ch + ALIGN, false);
                // mul_bitmaps: src * clip
                const sFirst = so + atop * as + aleft;
                const cFirst = btop * bs + bleft;
                if (kernel?.mulClip?.(copy, ns, src, sFirst, as, clip.buffer, cFirst, bs, cw, ch)) {
                    copy.fill(0, (ch - 1) * ns + cw);
                }
                else {
                    copy.fill(0);
                    spans ??= raster.bitmaps.clipSpansOf(clipEntry);
                    for (let row = 0; row < ch; row++) {
                        // a zero clip byte gives 0, which the fill already wrote
                        const from = Math.max(spans[2 * (btop + row)], bleft);
                        const to = Math.min(spans[2 * (btop + row) + 1], bleft + cw - 1);
                        if (from > to)
                            continue;
                        const skip = from - bleft;
                        let d = row * ns + skip;
                        let sIdx = so + (atop + row) * as + aleft + skip;
                        let c = (btop + row) * bs + from;
                        for (let col = from; col <= to; col++, d++, sIdx++, c++) {
                            copy[d] = (src[sIdx] * clip.buffer[c] + 255) >> 8;
                        }
                    }
                }
                out.buffers[i] = copy;
                out.maskId[i] = 0;
                out.offset[i] = 0;
                out.dstX[i] = ax + aleft;
                out.dstY[i] = ay + atop;
                out.width[i] = cw;
                out.height[i] = ch;
                out.stride[i] = ns;
            }
        }
    }
    // add_background: the BorderStyle 4 box over the event area, grown by the shadow.
    /** @frameLoop */
    addBackground(out, ev, s, box) {
        const sizeX = ev.endShadowX > 0 ? EventImageBuilder.lround(ev.endShadowX * ev.borderScaleX) : 0;
        const sizeY = ev.endShadowY > 0 ? EventImageBuilder.lround(ev.endShadowY * ev.borderScaleY) : 0;
        const left = EventImageBuilder.clamp(box.left - sizeX, 0, s.frameWidth);
        const top = EventImageBuilder.clamp(box.top - sizeY, 0, s.frameHeight);
        const right = EventImageBuilder.clamp(box.left + box.width + sizeX, 0, s.frameWidth);
        const bottom = EventImageBuilder.clamp(box.top + box.height + sizeY, 0, s.frameHeight);
        const w = right - left;
        const h = bottom - top;
        if (w < 1 || h < 1)
            return false;
        const mask = out.pool.alloc(w * h);
        mask.fill(OPAQUE_MASK);
        out.add(mask, 0, w, w, h, left, top, applyFade(ev.endC3, ev.fade));
        return true;
    }
    /** @frameLoop */
    static lround(x) {
        return x < 0 ? -Math.round(-x) : Math.round(x);
    }
    /** @frameLoop */
    static clamp(v, lo, hi) {
        return v < lo ? lo : v > hi ? hi : v;
    }
}
