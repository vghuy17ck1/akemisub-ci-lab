// Port of libass ass_blur.c (cascade blur) and the C kernels in c/c_blur.c and c/blur_template.h.
// Planes are 16-bit with a zero guard border, so the kernels read neighbours without bounds
// checks. libass keeps the same data in vertical stripes; edge values are zero in both.
import { frexpExp } from '../geometry/transform.js';
const GUARD = 16;
const POSITION_PRECISION = 8.0;
const BLUR_PRECISION = 1.0 / 256;
const BLUR_SCALE = (64 * BLUR_PRECISION) / POSITION_PRECISION;
const MAX_RADIUS = 8;
const METHOD_MEMO_BITS = 12;
const METHOD_MEMO = 1 << METHOD_MEMO_BITS;
// dither_line in c_blur.c, indexed by row and column parity
const DITHER_EVEN_ROW_EVEN_COL = 8;
const DITHER_EVEN_ROW_ODD_COL = 40;
const DITHER_ODD_ROW_EVEN_COL = 56;
const DITHER_ODD_ROW_ODD_COL = 24;
// ass_stripe_unpack for every byte value
const UNPACK_TABLE = new Int16Array(256);
for (let v = 0; v < 256; v++)
    UNPACK_TABLE[v] = ((((v << 7) | (v >> 1)) + 1) & 0xffff) >> 1;
/** restore_blur in ass_render.c: the squared sigma of a quantized blur. @frameLoop */
export function restoreBlur(qblur) {
    const sigma = Math.expm1(BLUR_PRECISION * qblur) / BLUR_SCALE;
    return sigma * sigma;
}
/** Pass count and tap weights of one axis, as find_best_method chooses them. */
export class BlurMethod {
    level = 0;
    radius = 0;
    coeff = new Int16Array(MAX_RADIUS);
}
/** The size and origin shift that blurring a mask causes. */
export class BlurGrowth {
    w = 0;
    h = 0;
    /** How far the mask grows to the left and to the top. */
    dx = 0;
    dy = 0;
}
class Plane {
    data = new Int16Array(0);
    w = 0;
    h = 0;
    stride = 0;
    // Per row, the half-open column range that can hold nonzero values. Outside it the row is
    // exactly zero, so the kernels skip it.
    lo = new Int32Array(0);
    hi = new Int32Array(0);
    /** @frameLoop */
    resize(w, h) {
        const stride = w + 2 * GUARD;
        const size = stride * (h + 2 * GUARD);
        // frame-loop-ignore: grows only when a plane is larger than all earlier ones
        if (size > this.data.length)
            this.data = new Int16Array(size);
        if (h > this.lo.length) {
            // frame-loop-ignore: grows only when a plane is taller than all earlier ones
            this.lo = new Int32Array(h);
            // frame-loop-ignore: same growth as lo
            this.hi = new Int32Array(h);
        }
        this.w = w;
        this.h = h;
        this.stride = stride;
    }
    /** Zeroes the whole plane, guard border included. @frameLoop */
    clear() {
        this.data.fill(0, 0, this.stride * (this.h + 2 * GUARD));
    }
}
export class GaussianBlur {
    /** WebAssembly passes, which `blur` tries before the TypeScript ones. */
    wasm = null;
    planes = [new Plane(), new Plane()];
    methodX = new BlurMethod();
    methodY = new BlurMethod();
    mu = new Float64Array(8);
    /** Calls of find_best_method that were found in the memo, and those that were computed. */
    memoHits = 0;
    memoMisses = 0;
    // blur methods by squared sigma, which scripts with many blurred runs repeat
    memoKey = new Float64Array(METHOD_MEMO).fill(-1);
    keyBits = new Float64Array(1);
    keyWords = new Int32Array(this.keyBits.buffer);
    memoLevel = new Int32Array(METHOD_MEMO);
    memoRadius = new Int32Array(METHOD_MEMO);
    memoCoeff = new Int16Array(METHOD_MEMO * MAX_RADIUS);
    kernel = new Float64Array(4);
    matFreq = new Float64Array(17);
    vecFreq = new Float64Array(12);
    vec = new Float64Array(8);
    mat = new Float64Array(64);
    /**
     * ass_gaussian_blur: blurs bm in place, growing it on every side.
     * @returns false when the blurred bitmap does not fit, leaving bm unchanged
     * @frameLoop
     */
    blur(bm, r2x, r2y) {
        return this.blurFrom(bm, bm, r2x, r2y);
    }
    /**
     * The blur of `input` into `bm`, which takes the size of the result. `bm.left` and `bm.top`
     * must be the origin of `input` and move by the growth. `input` is not changed.
     * @returns false when the blurred bitmap does not fit, leaving `bm` as it was
     * @frameLoop
     */
    blurFrom(bm, input, r2x, r2y) {
        const bx = this.methodX;
        const by = this.methodY;
        this.findBestMethod(bx, r2x);
        if (r2y === r2x)
            this.copyMethod(by, bx);
        else
            this.findBestMethod(by, r2y);
        const offsetX = ((2 * bx.radius + 9) << bx.level) - 5;
        const offsetY = ((2 * by.radius + 9) << by.level) - 5;
        const endW = ((input.w + offsetX) & ~((1 << bx.level) - 1)) - 4;
        const endH = ((input.h + offsetY) & ~((1 << by.level) - 1)) - 4;
        // the stripe size check of ass_gaussian_blur, with the C engine's 8-pixel stripes
        if ((((endW + 7) & ~7) >>> 0) * endH > 0x7fffffff / 4)
            return false;
        if (this.wasm) {
            // a mask in the kernel memory is blurred into another one there, with no copy
            if (bm !== input && bm.ensure(endW, endH, false)) {
                const left = ((bx.radius + 4) << bx.level) - 4;
                const top = ((by.radius + 4) << by.level) - 4;
                if (this.wasm.blurTo(input.buffer, input.w, input.h, input.stride, bx, by, bm.buffer, bm.stride, endH)) {
                    bm.left -= left;
                    bm.top -= top;
                    return true;
                }
            }
            const out = this.wasm.blur(input.buffer, input.w, input.h, input.stride, bx, by, bm.strideFor(endW), endH);
            if (out) {
                if (!bm.ensure(endW, endH, false))
                    return false;
                bm.left -= ((bx.radius + 4) << bx.level) - 4;
                bm.top -= ((by.radius + 4) << by.level) - 4;
                bm.buffer.set(out);
                return true;
            }
        }
        let src = this.planes[0];
        let dst = this.planes[1];
        let tmp;
        this.unpack(src, input);
        for (let i = 0; i < by.level; i++) {
            this.shrinkVert(dst, src);
            tmp = src;
            src = dst;
            dst = tmp;
        }
        for (let i = 0; i < bx.level; i++) {
            this.shrinkHorz(dst, src);
            tmp = src;
            src = dst;
            dst = tmp;
        }
        this.blurHorz(dst, src, bx.coeff, bx.radius);
        tmp = src;
        src = dst;
        dst = tmp;
        this.blurVert(dst, src, by.coeff, by.radius);
        tmp = src;
        src = dst;
        dst = tmp;
        for (let i = 0; i < bx.level; i++) {
            this.expandHorz(dst, src);
            tmp = src;
            src = dst;
            dst = tmp;
        }
        for (let i = 0; i < by.level; i++) {
            this.expandVert(dst, src);
            tmp = src;
            src = dst;
            dst = tmp;
        }
        // ass_gaussian_blur asserts w == end_w and h == end_h here
        if (!bm.ensure(src.w, src.h, false))
            return false;
        bm.left -= ((bx.radius + 4) << bx.level) - 4;
        bm.top -= ((by.radius + 4) << by.level) - 4;
        GaussianBlur.pack(bm, src);
        return true;
    }
    /**
     * The size and origin ass_gaussian_blur gives a mask of w x h without blurring it, or false when
     * the result does not fit, which leaves the mask as it is.
     * @frameLoop
     */
    growth(w, h, r2x, r2y, out) {
        const bx = this.methodX;
        const by = this.methodY;
        this.findBestMethod(bx, r2x);
        if (r2y === r2x)
            this.copyMethod(by, bx);
        else
            this.findBestMethod(by, r2y);
        const offsetX = ((2 * bx.radius + 9) << bx.level) - 5;
        const offsetY = ((2 * by.radius + 9) << by.level) - 5;
        const endW = ((w + offsetX) & ~((1 << bx.level) - 1)) - 4;
        const endH = ((h + offsetY) & ~((1 << by.level) - 1)) - 4;
        if ((((endW + 7) & ~7) >>> 0) * endH > 0x7fffffff / 4)
            return false;
        out.w = endW;
        out.h = endH;
        out.dx = ((bx.radius + 4) << bx.level) - 4;
        out.dy = ((by.radius + 4) << by.level) - 4;
        return true;
    }
    /** Chooses the method for one axis. The GPU blur runs the same passes from it. @frameLoop */
    method(out, r2) {
        this.findBestMethod(out, r2);
    }
    /** @frameLoop */
    copyMethod(dst, src) {
        dst.level = src.level;
        dst.radius = src.radius;
        dst.coeff.set(src.coeff);
    }
    // find_best_method
    /** @frameLoop */
    findBestMethod(blur, r2) {
        // the slot comes from all 64 bits of r2, which the memo then compares exactly
        this.keyBits[0] = r2;
        const words = this.keyWords;
        const mixed = Math.imul(words[0] ^ Math.imul(words[1], 0x9e3779b1), 0x85ebca6b);
        const slot = mixed >>> (32 - METHOD_MEMO_BITS);
        if (this.memoKey[slot] === r2) {
            this.memoHits++;
            blur.level = this.memoLevel[slot];
            blur.radius = this.memoRadius[slot];
            for (let i = 0; i < MAX_RADIUS; i++) {
                blur.coeff[i] = this.memoCoeff[slot * MAX_RADIUS + i];
            }
            return;
        }
        this.memoMisses++;
        this.chooseMethod(blur, r2);
        this.memoKey[slot] = r2;
        this.memoLevel[slot] = blur.level;
        this.memoRadius[slot] = blur.radius;
        this.memoCoeff.set(blur.coeff, slot * MAX_RADIUS);
    }
    /** @frameLoop */
    chooseMethod(blur, r2) {
        const mu = this.mu;
        mu.fill(0);
        if (r2 < 0.5) {
            blur.level = 0;
            blur.radius = 4;
            mu[1] = 0.085 * r2 * r2 * r2;
            mu[0] = 0.5 * r2 - 4 * mu[1];
        }
        else {
            const x = Math.sqrt(0.11569 * r2 + 0.20591047);
            const level = frexpExp(x);
            const frac = x * 2 ** -level;
            blur.level = level;
            const mul = 0.25 ** level;
            blur.radius = Math.max(8 - Math.trunc((10.1525 + 0.8335 * mul) * (1 - frac)), 4);
            this.calcCoeff(blur.radius, r2, mul);
        }
        for (let i = 0; i < blur.radius; i++)
            blur.coeff[i] = Math.trunc(0x10000 * mu[i] + 0.5);
    }
    // calc_coeff, writing this.mu
    /** @frameLoop */
    calcCoeff(n, r2, mul) {
        const w = 12096;
        const kernel = this.kernel;
        kernel[0] = (((+3280 / w) * mul + 1092 / w) * mul + 2520 / w) * mul + 5204 / w;
        kernel[1] = (((-2460 / w) * mul - 273 / w) * mul - 210 / w) * mul + 2943 / w;
        kernel[2] = (((+984 / w) * mul - 546 / w) * mul - 924 / w) * mul + 486 / w;
        kernel[3] = (((-164 / w) * mul + 273 / w) * mul - 126 / w) * mul + 17 / w;
        const matFreq = this.matFreq;
        matFreq.fill(0);
        matFreq.set(kernel);
        GaussianBlur.coeffFilter(matFreq, 7, kernel);
        const vecFreq = this.vecFreq;
        vecFreq.fill(0);
        GaussianBlur.calcGauss(vecFreq, n + 4, r2 * mul);
        GaussianBlur.coeffFilter(vecFreq, n + 1, kernel);
        const mat = this.mat;
        GaussianBlur.calcMatrix(mat, matFreq, n);
        const vec = this.vec;
        for (let i = 0; i < n; i++) {
            vec[i] =
                matFreq[0] -
                    matFreq[i + 1] -
                    vecFreq[0] +
                    vecFreq[i + 1];
        }
        for (let i = 0; i < n; i++) {
            let res = 0;
            for (let j = 0; j < n; j++)
                res += mat[i * 8 + j] * vec[j];
            this.mu[i] = Math.max(0, res);
        }
    }
    /** @frameLoop */
    static calcGauss(res, n, r2) {
        const alpha = 0.5 / r2;
        let mul = Math.exp(-alpha);
        const mul2 = mul * mul;
        let cur = Math.sqrt(alpha / Math.PI);
        res[0] = cur;
        cur *= mul;
        res[1] = cur;
        for (let i = 2; i < n; i++) {
            mul *= mul2;
            cur *= mul;
            res[i] = cur;
        }
    }
    /** @frameLoop */
    static coeffFilter(coeff, n, kernel) {
        let prev1 = coeff[1];
        let prev2 = coeff[2];
        let prev3 = coeff[3];
        for (let i = 0; i < n; i++) {
            const res = coeff[i] * kernel[0] +
                (prev1 + coeff[i + 1]) * kernel[1] +
                (prev2 + coeff[i + 2]) * kernel[2] +
                (prev3 + coeff[i + 3]) * kernel[3];
            prev3 = prev2;
            prev2 = prev1;
            prev1 = coeff[i];
            coeff[i] = res;
        }
    }
    /** @frameLoop */
    static calcMatrix(mat, matFreq, n) {
        for (let i = 0; i < n; i++) {
            mat[i * 8 + i] =
                matFreq[2 * i + 2] +
                    3 * matFreq[0] -
                    4 * matFreq[i + 1];
            for (let j = i + 1; j < n; j++) {
                const v = matFreq[i + j + 2] +
                    matFreq[j - i] +
                    2 * (matFreq[0] - matFreq[i + 1] - matFreq[j + 1]);
                mat[i * 8 + j] = v;
                mat[j * 8 + i] = v;
            }
        }
        // invert transpose
        for (let k = 0; k < n; k++) {
            const z = 1 / mat[k * 8 + k];
            mat[k * 8 + k] = 1;
            for (let i = 0; i < n; i++) {
                if (i === k)
                    continue;
                const mul = mat[i * 8 + k] * z;
                mat[i * 8 + k] = 0;
                for (let j = 0; j < n; j++) {
                    mat[i * 8 + j] = mat[i * 8 + j] - mat[k * 8 + j] * mul;
                }
            }
            for (let j = 0; j < n; j++)
                mat[k * 8 + j] = mat[k * 8 + j] * z;
        }
    }
    // ass_stripe_unpack. A zero byte unpacks to zero, so only the span of nonzero bytes of a row is
    // copied and recorded.
    /** @frameLoop */
    unpack(dst, bm) {
        const { w, h, stride, buffer } = bm;
        dst.resize(w, h);
        dst.clear();
        const out = dst.data;
        for (let y = 0; y < h; y++) {
            const row = y * stride;
            let lo = 0;
            while (lo < w && buffer[row + lo] === 0)
                lo++;
            let hi = w;
            while (hi > lo && buffer[row + hi - 1] === 0)
                hi--;
            dst.lo[y] = lo;
            dst.hi[y] = hi;
            let d = (GUARD + y) * dst.stride + GUARD + lo;
            for (let s = row + lo; s < row + hi; s++, d++)
                out[d] = UNPACK_TABLE[buffer[s]];
        }
    }
    // ass_stripe_pack. The padding bytes of every row are zero, like the stripe version. Outside
    // the nonzero span the dithered value is zero too (the largest dither is 56, below 64).
    /** @frameLoop */
    static pack(bm, src) {
        const { h } = src;
        const out = bm.buffer;
        const outStride = bm.stride;
        const data = src.data;
        for (let y = 0; y < h; y++) {
            const row = y * outStride;
            const lo = src.lo[y];
            const hi = src.hi[y];
            out.fill(0, row, row + outStride);
            if (lo >= hi)
                continue;
            let s = (GUARD + y) * src.stride + GUARD + lo;
            const even = (y & 1) === 0;
            const d0 = even ? DITHER_EVEN_ROW_EVEN_COL : DITHER_ODD_ROW_EVEN_COL;
            const d1 = even ? DITHER_EVEN_ROW_ODD_COL : DITHER_ODD_ROW_ODD_COL;
            for (let x = lo; x < hi; x++, s++) {
                const v = data[s];
                out[row + x] = ((v - (v >> 8) + ((x & 1) === 0 ? d0 : d1)) & 0xffff) >> 6;
            }
        }
    }
    // shrink_func in c_blur.c
    /** @frameLoop */
    static shrink(p1p, p1n, z0p, z0n, n1p, n1n) {
        let r = (p1p + p1n + n1p + n1n) >> 1;
        r = (r + z0p + z0n) >> 1;
        r = (r + p1n + n1p) >> 1;
        return (r + z0p + z0n + 2) >> 2;
    }
    // ass_shrink_horz. A zero input gives zero, so only the columns the span of a row can reach are
    // computed and the plane is cleared first, like in blurHorz.
    /** @frameLoop */
    shrinkHorz(dst, src) {
        const dw = (src.w + 5) >> 1;
        dst.resize(dw, src.h);
        dst.clear();
        const s = src.data;
        const d = dst.data;
        for (let y = 0; y < src.h; y++) {
            const lo = src.lo[y];
            const hi = src.hi[y];
            if (lo >= hi) {
                dst.lo[y] = 0;
                dst.hi[y] = 0;
                continue;
            }
            // output x reads columns 2x - 4 to 2x + 1
            const x0 = lo >> 1;
            const x1 = Math.min(dw, ((hi + 3) >> 1) + 1);
            dst.lo[y] = x0;
            dst.hi[y] = x1;
            const sr = (GUARD + y) * src.stride + GUARD;
            const dr = (GUARD + y) * dst.stride + GUARD;
            for (let x = x0; x < x1; x++) {
                const i = sr + 2 * x - 4;
                d[dr + x] = GaussianBlur.shrink(s[i], s[i + 1], s[i + 2], s[i + 3], s[i + 4], s[i + 5]);
            }
        }
    }
    // ass_shrink_vert, with the span of an output row as the union of the rows it reads
    /** @frameLoop */
    shrinkVert(dst, src) {
        const dh = (src.h + 5) >> 1;
        const w = src.w;
        dst.resize(w, dh);
        dst.clear();
        const s = src.data;
        const d = dst.data;
        const st = src.stride;
        for (let y = 0; y < dh; y++) {
            let x0 = w;
            let x1 = 0;
            const to = Math.min(src.h - 1, 2 * y + 1);
            for (let r = Math.max(0, 2 * y - 4); r <= to; r++) {
                const lo = src.lo[r];
                const hi = src.hi[r];
                if (lo >= hi)
                    continue;
                if (lo < x0)
                    x0 = lo;
                if (hi > x1)
                    x1 = hi;
            }
            if (x0 >= x1) {
                dst.lo[y] = 0;
                dst.hi[y] = 0;
                continue;
            }
            dst.lo[y] = x0;
            dst.hi[y] = x1;
            const base = (GUARD + 2 * y - 4) * st + GUARD;
            const dr = (GUARD + y) * dst.stride + GUARD;
            for (let x = x0; x < x1; x++) {
                const i = base + x;
                d[dr + x] = GaussianBlur.shrink(s[i], s[i + st], s[i + 2 * st], s[i + 3 * st], s[i + 4 * st], s[i + 5 * st]);
            }
        }
    }
    // ass_expand_horz, with expand_func from c_blur.c. Only the columns i from lo to hi + 1 read a
    // nonzero value, and column i gives outputs 2i and 2i + 1.
    /** @frameLoop */
    expandHorz(dst, src) {
        const w = src.w;
        dst.resize(2 * w + 4, src.h);
        dst.clear();
        const s = src.data;
        const d = dst.data;
        for (let y = 0; y < src.h; y++) {
            const lo = src.lo[y];
            const hi = src.hi[y];
            if (lo >= hi) {
                dst.lo[y] = 0;
                dst.hi[y] = 0;
                continue;
            }
            const i1 = Math.min(w + 2, hi + 2);
            dst.lo[y] = 2 * lo;
            dst.hi[y] = 2 * i1;
            const sr = (GUARD + y) * src.stride + GUARD;
            const dr = (GUARD + y) * dst.stride + GUARD;
            for (let i = lo; i < i1; i++) {
                const p1 = s[sr + i - 2];
                const z0 = s[sr + i - 1];
                const n1 = s[sr + i];
                const r = ((((p1 + n1) & 0xffff) >> 1) + z0) & 0xffff;
                const r2 = r >> 1;
                d[dr + 2 * i] = (((((r2 + p1) & 0xffff) >> 1) + z0 + 1) & 0xffff) >> 1;
                d[dr + 2 * i + 1] = (((((r2 + n1) & 0xffff) >> 1) + z0 + 1) & 0xffff) >> 1;
            }
        }
    }
    // ass_expand_vert. Rows i - 2 to i give output rows 2i and 2i + 1.
    /** @frameLoop */
    expandVert(dst, src) {
        const w = src.w;
        dst.resize(w, 2 * src.h + 4);
        dst.clear();
        const s = src.data;
        const d = dst.data;
        const st = src.stride;
        for (let i = 0; i < src.h + 2; i++) {
            let x0 = w;
            let x1 = 0;
            const to = Math.min(src.h - 1, i);
            for (let r = Math.max(0, i - 2); r <= to; r++) {
                const lo = src.lo[r];
                const hi = src.hi[r];
                if (lo >= hi)
                    continue;
                if (lo < x0)
                    x0 = lo;
                if (hi > x1)
                    x1 = hi;
            }
            if (x0 >= x1) {
                dst.lo[2 * i] = 0;
                dst.hi[2 * i] = 0;
                dst.lo[2 * i + 1] = 0;
                dst.hi[2 * i + 1] = 0;
                continue;
            }
            dst.lo[2 * i] = x0;
            dst.hi[2 * i] = x1;
            dst.lo[2 * i + 1] = x0;
            dst.hi[2 * i + 1] = x1;
            const sb = (GUARD + i - 2) * st + GUARD;
            const db = (GUARD + 2 * i) * dst.stride + GUARD;
            for (let x = x0; x < x1; x++) {
                const p1 = s[sb + x];
                const z0 = s[sb + st + x];
                const n1 = s[sb + 2 * st + x];
                const r = ((((p1 + n1) & 0xffff) >> 1) + z0) & 0xffff;
                const r2 = r >> 1;
                d[db + x] = (((((r2 + p1) & 0xffff) >> 1) + z0 + 1) & 0xffff) >> 1;
                d[db + dst.stride + x] = (((((r2 + n1) & 0xffff) >> 1) + z0 + 1) & 0xffff) >> 1;
            }
        }
    }
    // blur_horz in blur_template.h. Taps with a zero coefficient add nothing, so only the taps up
    // to the last nonzero one run; r2 < 0.5 blurs use two of the four. Plane values stay in
    // 0..16384 (unpack gives at most 16384 and every later step is a non-negative weighted
    // average), so the int16 wrap of `a - c` in libass never triggers and is left out. Only the
    // span of each row that the nonzero input can reach is computed, the rest of the plane is zero.
    /** @frameLoop */
    blurHorz(dst, src, coeff, n) {
        const dw = src.w + 2 * n;
        dst.resize(dw, src.h);
        dst.clear();
        const taps = GaussianBlur.usedTaps(coeff, n);
        const s = src.data;
        const d = dst.data;
        const k1 = coeff[0];
        const k2 = coeff[1];
        const k3 = coeff[2];
        const k4 = coeff[3];
        const k5 = coeff[4];
        const k6 = coeff[5];
        const k7 = coeff[6];
        const k8 = coeff[7];
        for (let y = 0; y < src.h; y++) {
            const lo = src.lo[y];
            const hi = src.hi[y];
            if (lo >= hi) {
                dst.lo[y] = 0;
                dst.hi[y] = 0;
                continue;
            }
            const x0 = Math.max(0, lo + n - taps);
            const x1 = Math.min(dw, hi + n + taps);
            dst.lo[y] = x0;
            dst.hi[y] = x1;
            const sr = (GUARD + y) * src.stride + GUARD - n;
            const dr = (GUARD + y) * dst.stride + GUARD;
            if (taps === 2) {
                for (let x = x0; x < x1; x++) {
                    const i = sr + x;
                    const c = s[i];
                    const acc = 0x8000 +
                        Math.imul(s[i - 1] + s[i + 1] - 2 * c, k1) +
                        Math.imul(s[i - 2] + s[i + 2] - 2 * c, k2);
                    d[dr + x] = c + (acc >> 16);
                }
                continue;
            }
            if (taps === 8) {
                for (let x = x0; x < x1; x++) {
                    const i = sr + x;
                    const c = s[i];
                    const c2 = 2 * c;
                    const a = 0x8000 +
                        Math.imul(s[i - 1] + s[i + 1] - c2, k1) +
                        Math.imul(s[i - 2] + s[i + 2] - c2, k2) +
                        Math.imul(s[i - 3] + s[i + 3] - c2, k3) +
                        Math.imul(s[i - 4] + s[i + 4] - c2, k4) +
                        Math.imul(s[i - 5] + s[i + 5] - c2, k5) +
                        Math.imul(s[i - 6] + s[i + 6] - c2, k6) +
                        Math.imul(s[i - 7] + s[i + 7] - c2, k7) +
                        Math.imul(s[i - 8] + s[i + 8] - c2, k8);
                    d[dr + x] = c + (a >> 16);
                }
                continue;
            }
            if (taps === 5) {
                for (let x = x0; x < x1; x++) {
                    const i = sr + x;
                    const c = s[i];
                    const c2 = 2 * c;
                    const a = 0x8000 +
                        Math.imul(s[i - 1] + s[i + 1] - c2, k1) +
                        Math.imul(s[i - 2] + s[i + 2] - c2, k2) +
                        Math.imul(s[i - 3] + s[i + 3] - c2, k3) +
                        Math.imul(s[i - 4] + s[i + 4] - c2, k4) +
                        Math.imul(s[i - 5] + s[i + 5] - c2, k5);
                    d[dr + x] = c + (a >> 16);
                }
                continue;
            }
            for (let x = x0; x < x1; x++) {
                const c = s[sr + x];
                let acc = 0x8000;
                for (let i = taps; i > 0; i--) {
                    const k = coeff[i - 1];
                    acc =
                        (acc + Math.imul(s[sr + x - i] + s[sr + x + i] - 2 * c, k)) | 0;
                }
                d[dr + x] = c + (acc >> 16);
            }
        }
    }
    // blur_vert in blur_template.h, with the same tap and range reasoning as blurHorz. The span of
    // an output row is the union of the spans of the rows it reads.
    /** @frameLoop */
    blurVert(dst, src, coeff, n) {
        const w = src.w;
        const h = src.h;
        const dh = h + 2 * n;
        dst.resize(w, dh);
        dst.clear();
        const taps = GaussianBlur.usedTaps(coeff, n);
        const s = src.data;
        const d = dst.data;
        const st = src.stride;
        const k1 = coeff[0];
        const k2 = coeff[1];
        const k3 = coeff[2];
        const k4 = coeff[3];
        const k5 = coeff[4];
        const k6 = coeff[5];
        const k7 = coeff[6];
        const k8 = coeff[7];
        for (let y = 0; y < dh; y++) {
            let x0 = w;
            let x1 = 0;
            const from = Math.max(0, y - n - taps);
            const to = Math.min(h - 1, y - n + taps);
            for (let r = from; r <= to; r++) {
                const lo = src.lo[r];
                const hi = src.hi[r];
                if (lo >= hi)
                    continue;
                if (lo < x0)
                    x0 = lo;
                if (hi > x1)
                    x1 = hi;
            }
            if (x0 >= x1) {
                dst.lo[y] = 0;
                dst.hi[y] = 0;
                continue;
            }
            dst.lo[y] = x0;
            dst.hi[y] = x1;
            const center = (GUARD + y - n) * st + GUARD;
            const dr = (GUARD + y) * dst.stride + GUARD;
            if (taps === 2) {
                const up1 = center - st;
                const up2 = up1 - st;
                const down1 = center + st;
                const down2 = down1 + st;
                for (let x = x0; x < x1; x++) {
                    const c = s[center + x];
                    const a = 0x8000 +
                        Math.imul(s[up1 + x] + s[down1 + x] - 2 * c, k1) +
                        Math.imul(s[up2 + x] + s[down2 + x] - 2 * c, k2);
                    d[dr + x] = c + (a >> 16);
                }
                continue;
            }
            if (taps === 8) {
                const o1 = st, o2 = 2 * st, o3 = 3 * st, o4 = 4 * st, o5 = 5 * st, o6 = 6 * st, o7 = 7 * st, o8 = 8 * st;
                for (let x = center + x0, e = center + x1, o = dr + x0; x < e; x++, o++) {
                    const c = s[x];
                    const c2 = 2 * c;
                    const a = 0x8000 +
                        Math.imul(s[x - o1] + s[x + o1] - c2, k1) +
                        Math.imul(s[x - o2] + s[x + o2] - c2, k2) +
                        Math.imul(s[x - o3] + s[x + o3] - c2, k3) +
                        Math.imul(s[x - o4] + s[x + o4] - c2, k4) +
                        Math.imul(s[x - o5] + s[x + o5] - c2, k5) +
                        Math.imul(s[x - o6] + s[x + o6] - c2, k6) +
                        Math.imul(s[x - o7] + s[x + o7] - c2, k7) +
                        Math.imul(s[x - o8] + s[x + o8] - c2, k8);
                    d[o] = c + (a >> 16);
                }
                continue;
            }
            if (taps === 5) {
                const o1 = st, o2 = 2 * st, o3 = 3 * st, o4 = 4 * st, o5 = 5 * st;
                for (let x = center + x0, e = center + x1, o = dr + x0; x < e; x++, o++) {
                    const c = s[x];
                    const c2 = 2 * c;
                    const a = 0x8000 +
                        Math.imul(s[x - o1] + s[x + o1] - c2, k1) +
                        Math.imul(s[x - o2] + s[x + o2] - c2, k2) +
                        Math.imul(s[x - o3] + s[x + o3] - c2, k3) +
                        Math.imul(s[x - o4] + s[x + o4] - c2, k4) +
                        Math.imul(s[x - o5] + s[x + o5] - c2, k5);
                    d[o] = c + (a >> 16);
                }
                continue;
            }
            for (let x = x0; x < x1; x++) {
                const c = s[center + x];
                const c2 = 2 * c;
                let a = 0x8000;
                for (let i = taps; i > 0; i--) {
                    const o = i * st;
                    a =
                        (a +
                            Math.imul(s[center + x - o] + s[center + x + o] - c2, coeff[i - 1])) |
                            0;
                }
                d[dr + x] = c + (a >> 16);
            }
        }
    }
    /** Number of taps up to the last nonzero coefficient. @frameLoop */
    static usedTaps(coeff, n) {
        let taps = n;
        while (taps > 0 && coeff[taps - 1] === 0)
            taps--;
        return taps;
    }
}
