import { rescaleAB, rescaleC } from './fixed64.js';
import { SEG_A, SEG_B, SEG_DN, SEG_EXACT_LEFT, SEG_FLAGS, SEG_INTS, SEG_SCALE, SEG_UL_DR, SEG_XMAX, SEG_XMIN, SEG_YMAX, SEG_YMIN, } from './segment-buffer.js';
// Tile kernels of c/rasterizer_template.h. int16_t arithmetic is wrapped explicitly.
export class TileKernels {
    tileOrder;
    tileSize;
    fullValue;
    mergeTile; // scratch tile of the two-segment case
    res;
    touched; // rows a segment wrote to in `res`
    delta;
    va;
    va1;
    va2;
    constructor(tileOrder) {
        const size = 1 << tileOrder;
        this.tileOrder = tileOrder;
        this.tileSize = size;
        this.fullValue = 1 << (14 - tileOrder);
        this.mergeTile = new Uint8Array(size * size);
        this.res = new Int16Array(size * size);
        this.touched = new Uint8Array(size);
        this.delta = new Int16Array(size + 2);
        this.va = new Int16Array(size);
        this.va1 = new Int16Array(size);
        this.va2 = new Int16Array(size);
    }
    /** @frameLoop */
    fillSolid(buf, offset, stride, set) {
        const value = set ? 255 : 0;
        const size = this.tileSize;
        for (let y = 0; y < size; y++) {
            // a loop beats `fill` on rows this short
            for (let x = 0; x < size; x++)
                buf[offset + x] = value;
            offset += stride;
        }
    }
    /** @frameLoop */
    fillHalfplane(buf, offset, stride, a, b, c, scale) {
        const order = this.tileOrder;
        const size = this.tileSize;
        const full = this.fullValue;
        const va1 = this.va1;
        const va2 = this.va2;
        const aa = (rescaleAB(a, scale, order) << 16) >> 16;
        const bb = (rescaleAB(b, scale, order) << 16) >> 16;
        let cc = ((rescaleC(c, scale, order) + full / 2 - ((aa + bb) >> 1)) << 16) >> 16;
        const absA = aa < 0 ? -aa : aa;
        const absB = bb < 0 ? -bb : bb;
        const delta = (((Math.min(absA, absB) + 2) >> 2) << 16) >> 16;
        for (let x = 0; x < size; x++) {
            va1[x] = aa * x - delta;
            va2[x] = aa * x + delta;
        }
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                let c1 = ((cc - va1[x]) << 16) >> 16;
                let c2 = ((cc - va2[x]) << 16) >> 16;
                c1 = c1 < 0 ? 0 : c1 > full ? full : c1;
                c2 = c2 < 0 ? 0 : c2 > full ? full : c2;
                const res = (((c1 + c2) >> (7 - order)) << 16) >> 16;
                buf[offset + x] = res < 255 ? res : 255;
            }
            offset += stride;
            cc = ((cc - bb) << 16) >> 16;
        }
    }
    // update_border_line: trapezoid top or bottom row with antialiasing.
    /** @frameLoop */
    updateBorderLine(row, a, absA, b, absB, c, up, dn) {
        const order = this.tileOrder;
        const full = this.fullValue;
        const res = this.res;
        const va = this.va;
        this.touched[row >> order] = 1;
        let size = ((dn - up) << 16) >> 16;
        let w = ((full + (size << (8 - order)) - absA) << 16) >> 16;
        w = ((Math.min(w, full) << (2 * order - 5)) << 16) >> 16;
        const dcB = (((absB * size) >> 6) << 16) >> 16;
        const dc = (((Math.min(absA, dcB) + 2) >> 2) << 16) >> 16;
        const base = (((b * (((up + dn) << 16) >> 16)) >> 7) << 16) >> 16;
        const offs1 = ((size - (((base + dc) * w) >> 16)) << 16) >> 16;
        const offs2 = ((size - (((base - dc) * w) >> 16)) << 16) >> 16;
        size = ((size << 1) << 16) >> 16;
        const tileSize = this.tileSize;
        if (absA * (tileSize - 1) < 32768) {
            // va[x] is a * x here
            let t = c;
            for (let x = row, e = row + tileSize; x < e; x += 2) {
                const cwA = (((t * w) >> 16) << 16) >> 16;
                const cwB = ((((t - a) * w) >> 16) << 16) >> 16;
                let a1 = ((cwA + offs1) << 16) >> 16;
                let a2 = ((cwA + offs2) << 16) >> 16;
                let b1 = ((cwB + offs1) << 16) >> 16;
                let b2 = ((cwB + offs2) << 16) >> 16;
                a1 = a1 < 0 ? 0 : a1 > size ? size : a1;
                a2 = a2 < 0 ? 0 : a2 > size ? size : a2;
                b1 = b1 < 0 ? 0 : b1 > size ? size : b1;
                b2 = b2 < 0 ? 0 : b2 > size ? size : b2;
                res[x] = res[x] + a1 + a2;
                res[x + 1] = res[x + 1] + b1 + b2;
                t -= a + a;
            }
            return;
        }
        for (let x = 0; x < tileSize; x++) {
            const cw = ((((c - va[x]) * w) >> 16) << 16) >> 16;
            let c1 = ((cw + offs1) << 16) >> 16;
            let c2 = ((cw + offs2) << 16) >> 16;
            c1 = c1 < 0 ? 0 : c1 > size ? size : c1;
            c2 = c2 < 0 ? 0 : c2 > size ? size : c2;
            res[row + x] = res[row + x] + c1 + c2;
        }
    }
    /** @frameLoop */
    fillGeneric(buf, offset, stride, lines, first, count, winding) {
        const order = this.tileOrder;
        const size = this.tileSize;
        const full = this.fullValue;
        const res = this.res;
        const delta = this.delta;
        const va = this.va;
        const touched = this.touched;
        res.fill(0);
        delta.fill(0);
        touched.fill(0);
        for (let k = first; k < first + count; k++) {
            const flags = lines.v[k * SEG_INTS + SEG_FLAGS];
            const xMin = lines.v[k * SEG_INTS + SEG_XMIN];
            const yMin = lines.v[k * SEG_INTS + SEG_YMIN];
            const yMax = lines.v[k * SEG_INTS + SEG_YMAX];
            let upDelta = flags & SEG_DN ? 4 : 0;
            let dnDelta = upDelta;
            if (!xMin && flags & SEG_EXACT_LEFT)
                dnDelta ^= 4;
            if (flags & SEG_UL_DR) {
                const tmp = upDelta;
                upDelta = dnDelta;
                dnDelta = tmp;
            }
            let up = yMin >> 6;
            const dn = yMax >> 6;
            const upPos = yMin & 63;
            const upDelta1 = upDelta * upPos;
            const dnPos = yMax & 63;
            const dnDelta1 = dnDelta * dnPos;
            delta[up + 1] = delta[up + 1] - upDelta1;
            delta[up] = delta[up] - ((upDelta << 6) - upDelta1);
            delta[dn + 1] = delta[dn + 1] + dnDelta1;
            delta[dn] = delta[dn] + ((dnDelta << 6) - dnDelta1);
            if (yMin === yMax)
                continue;
            const scale = lines.v[k * SEG_INTS + SEG_SCALE];
            const a = (rescaleAB(lines.v[k * SEG_INTS + SEG_A], scale, order) << 16) >> 16;
            const b = (rescaleAB(lines.v[k * SEG_INTS + SEG_B], scale, order) << 16) >> 16;
            let c = ((rescaleC(lines.c[k], scale, order) - (a >> 1) - b * up) << 16) >> 16;
            const absA = a < 0 ? -a : a;
            if ((upPos || dnPos) && absA * (size - 1) >= 32768) {
                for (let x = 0; x < size; x++)
                    va[x] = a * x;
            }
            const absB = b < 0 ? -b : b;
            const dc = (((Math.min(absA, absB) + 2) >> 2) << 16) >> 16;
            const base = ((full / 2 - (b >> 1)) << 16) >> 16;
            const dc1 = ((base + dc) << 16) >> 16;
            const dc2 = ((base - dc) << 16) >> 16;
            if (upPos) {
                if (dn === up) {
                    this.updateBorderLine(up * size, a, absA, b, absB, c, upPos, dnPos);
                    continue;
                }
                this.updateBorderLine(up * size, a, absA, b, absB, c, upPos, 64);
                up++;
                c = ((c - b) << 16) >> 16;
            }
            const sum = full + full;
            const wide = a * (size - 1);
            for (let y = up; y < dn; y++) {
                const row = y * size;
                touched[y] = 1;
                const u1 = c + dc1;
                const u2 = c + dc2;
                // u1 >= u2, so a row is a left run, a ramp and a right run. With no int16 wrap the runs
                // are all 0 or all full, and only the ramp needs the clamps.
                if (a !== 0 && (a > 0 ? u1 : u1 - wide) <= 32767 && (a > 0 ? u2 - wide : u2) >= -32768) {
                    let lo;
                    let hi;
                    if (a > 0) {
                        lo = u2 < full ? 0 : Math.min(size, (((u2 - full) / a) | 0) + 1);
                        hi = u1 <= 0 ? 0 : Math.min(size, ((u1 + a - 1) / a) | 0);
                    }
                    else {
                        lo = u1 > 0 ? 0 : Math.min(size, ((-u1 / -a) | 0) + 1);
                        hi = u2 >= full ? 0 : Math.min(size, ((full - u2 - a - 1) / -a) | 0);
                    }
                    const fullValue = sum >> (7 - order);
                    const left = a > 0 ? fullValue : 0;
                    const right = a > 0 ? 0 : fullValue;
                    if (left)
                        for (let x = 0; x < lo; x++)
                            res[row + x] = res[row + x] + left;
                    let t1 = u1 - a * lo;
                    let t2 = u2 - a * lo;
                    for (let x = lo; x < hi; x++) {
                        const c1 = t1 < 0 ? 0 : t1 > full ? full : t1;
                        const c2 = t2 < 0 ? 0 : t2 > full ? full : t2;
                        res[row + x] = res[row + x] + ((c1 + c2) >> (7 - order));
                        t1 -= a;
                        t2 -= a;
                    }
                    if (right)
                        for (let x = hi; x < size; x++)
                            res[row + x] = res[row + x] + right;
                }
                else {
                    let t1 = u1;
                    let t2 = u2;
                    for (let x = 0; x < size; x++) {
                        let c1 = (t1 << 16) >> 16;
                        let c2 = (t2 << 16) >> 16;
                        c1 = c1 < 0 ? 0 : c1 > full ? full : c1;
                        c2 = c2 < 0 ? 0 : c2 > full ? full : c2;
                        res[row + x] = res[row + x] + ((c1 + c2) >> (7 - order));
                        t1 -= a;
                        t2 -= a;
                    }
                }
                c = ((c - b) << 16) >> 16;
            }
            if (dnPos)
                this.updateBorderLine(dn * size, a, absA, b, absB, c, 0, dnPos);
        }
        let cur = ((256 * ((winding << 24) >> 24)) << 16) >> 16;
        for (let y = 0; y < size; y++) {
            cur = ((cur + delta[y]) << 16) >> 16;
            const row = y * size;
            if (!touched[y]) {
                // no segment wrote to this row, so `res` is 0 there
                const neg = (-cur << 16) >> 16;
                const val = cur > neg ? cur : neg;
                const fill = val < 255 ? val : 255;
                for (let x = 0; x < size; x++)
                    buf[offset + x] = fill;
                offset += stride;
                continue;
            }
            for (let x = 0; x < size; x++) {
                let val = ((res[row + x] + cur) << 16) >> 16;
                const neg = (-val << 16) >> 16;
                val = val > neg ? val : neg;
                buf[offset + x] = val < 255 ? val : 255;
            }
            offset += stride;
        }
    }
    /** @frameLoop */
    merge(buf, offset, stride) {
        const size = this.tileSize;
        const tile = this.mergeTile;
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const t = tile[y * size + x];
                if (t > buf[offset + x])
                    buf[offset + x] = t;
            }
            offset += stride;
        }
    }
}
