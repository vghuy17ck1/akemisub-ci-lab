import { mulFix } from '../fixed.js';
import { TAG_ON } from '../outline.js';
export const DIR_NONE = 4;
export const DIR_RIGHT = 1;
export const DIR_LEFT = -1;
export const DIR_UP = 2;
export const DIR_DOWN = -2;
export const ORIENTATION_NONE = 0;
export const ORIENTATION_CW = 1;
export const ORIENTATION_CCW = -1;
export const FLAG_ON = 1;
export const FLAG_WEAK_INTERPOLATION = 1 << 4;
export const FLAG_NEAR = 1 << 5;
const COORD_MAX = 1 << 24;
const COORD_MIN = -COORD_MAX;
const MAX_POINTS = 0xffff;
export function computeDirection(dx, dy) {
    let dir;
    let longArm;
    let shortArm;
    if (dy >= dx) {
        if (dy >= -dx) {
            dir = DIR_UP;
            longArm = dy;
            shortArm = dx;
        }
        else {
            dir = DIR_LEFT;
            longArm = -dx;
            shortArm = dy;
        }
    }
    else if (dy >= -dx) {
        dir = DIR_RIGHT;
        longArm = dx;
        shortArm = dy;
    }
    else {
        dir = DIR_DOWN;
        longArm = -dy;
        shortArm = dx;
    }
    const absShort = shortArm < 0 ? -shortArm : shortArm;
    return longArm <= 14 * absShort ? DIR_NONE : dir;
}
export function normalizeDirection(dir) {
    if (dir === DIR_LEFT)
        return DIR_RIGHT;
    if (dir === DIR_DOWN)
        return DIR_UP;
    return dir;
}
function clampCoord(v) {
    if (v < COORD_MIN)
        return COORD_MIN;
    if (v > COORD_MAX)
        return COORD_MAX;
    return v;
}
// Runtime approximation matching ft_corner_is_flat in src/base/ftcalc.c.
function hypotApprox(x, y) {
    const ax = x < 0 ? -x : x;
    const ay = y < 0 ? -y : y;
    return ax > ay ? ax + ((3 * ay) >> 3) : ay + ((3 * ax) >> 3);
}
function isCornerFlatJit(inX, inY, outX, outY) {
    const dIn = hypotApprox(inX, inY);
    const dOut = hypotApprox(outX, outY);
    const dHypot = hypotApprox(inX + outX, inY + outY);
    return dIn + dOut - dHypot < dHypot >> 4;
}
function grow(from, to) {
    to.set(from);
    return to;
}
export class AutohintOutline {
    unitsPerEm = 0;
    pointCount = 0;
    contourCount = 0;
    orientation = ORIENTATION_NONE;
    fx = new Int32Array(256);
    fy = new Int32Array(256);
    ox = new Int32Array(256);
    oy = new Int32Array(256);
    u = new Int32Array(256);
    v = new Int32Array(256);
    flags = new Uint8Array(256);
    inDir = new Int8Array(256);
    outDir = new Int8Array(256);
    nextIx = new Uint16Array(256);
    prevIx = new Uint16Array(256);
    contourFirst = new Uint16Array(32);
    contourLast = new Uint16Array(32);
    clear() {
        this.unitsPerEm = 0;
        this.pointCount = 0;
        this.contourCount = 0;
        this.orientation = ORIENTATION_NONE;
    }
    fill(face, glyph, scratch) {
        this.clear();
        scratch.reset();
        if (!face.loadOutline(glyph, 0x10000, 0x10000, scratch))
            return false;
        const pCount = scratch.pointCount;
        const rawContours = scratch.contourCount;
        if (pCount > MAX_POINTS || rawContours > MAX_POINTS)
            return false;
        this.ensurePoints(pCount);
        this.ensureContours(rawContours);
        const sx = scratch.x;
        const sy = scratch.y;
        const st = scratch.tags;
        for (let i = 0; i < pCount; i++) {
            this.fx[i] = clampCoord(sx[i]);
            this.fy[i] = clampCoord(sy[i]);
            this.flags[i] = st[i] === TAG_ON ? FLAG_ON : 0;
            this.inDir[i] = DIR_NONE;
            this.outDir[i] = DIR_NONE;
        }
        let cCount = 0;
        let first = 0;
        const ends = scratch.contourEnds;
        for (let c = 0; c < rawContours; c++) {
            const last = ends[c];
            if (first <= last && last < pCount) {
                this.contourFirst[cCount] = first;
                this.contourLast[cCount] = last;
                cCount++;
            }
            if (last >= first)
                first = last + 1;
        }
        this.unitsPerEm = face.unitsPerEm;
        this.pointCount = pCount;
        this.contourCount = cCount;
        if (pCount === 0 || cCount === 0)
            return true;
        const nearLimit = Math.trunc((20 * this.unitsPerEm) / 2048);
        this.linkPoints();
        this.markNearPoints(nearLimit);
        this.computeDirections(nearLimit);
        this.simplifyTopology();
        this.checkRemainingWeakPoints();
        this.computeOrientation();
        return true;
    }
    scale(xScale, yScale) {
        const n = this.pointCount;
        for (let i = 0; i < n; i++) {
            this.ox[i] = mulFix(this.fx[i], xScale);
            this.oy[i] = mulFix(this.fy[i], yScale);
        }
    }
    ensurePoints(need) {
        if (need <= this.fx.length)
            return;
        let size = this.fx.length;
        while (size < need)
            size *= 2;
        this.fx = grow(this.fx, new Int32Array(size));
        this.fy = grow(this.fy, new Int32Array(size));
        this.ox = grow(this.ox, new Int32Array(size));
        this.oy = grow(this.oy, new Int32Array(size));
        this.u = grow(this.u, new Int32Array(size));
        this.v = grow(this.v, new Int32Array(size));
        this.flags = grow(this.flags, new Uint8Array(size));
        this.inDir = grow(this.inDir, new Int8Array(size));
        this.outDir = grow(this.outDir, new Int8Array(size));
        this.nextIx = grow(this.nextIx, new Uint16Array(size));
        this.prevIx = grow(this.prevIx, new Uint16Array(size));
    }
    ensureContours(need) {
        if (need <= this.contourFirst.length)
            return;
        let size = this.contourFirst.length;
        while (size < need)
            size *= 2;
        this.contourFirst = grow(this.contourFirst, new Uint16Array(size));
        this.contourLast = grow(this.contourLast, new Uint16Array(size));
    }
    linkPoints() {
        for (let c = 0; c < this.contourCount; c++) {
            const first = this.contourFirst[c];
            const last = this.contourLast[c];
            let prev = last;
            for (let i = first; i <= last; i++) {
                this.prevIx[i] = prev;
                this.nextIx[i] = i + 1;
                prev = i;
            }
            this.nextIx[last] = first;
        }
    }
    markNearPoints(nearLimit) {
        for (let c = 0; c < this.contourCount; c++) {
            const first = this.contourFirst[c];
            const last = this.contourLast[c];
            let prev = last;
            for (let i = first; i <= last; i++) {
                const dx = this.fx[i] - this.fx[prev];
                const dy = this.fy[i] - this.fy[prev];
                if (Math.abs(dx) + Math.abs(dy) < nearLimit) {
                    this.flags[prev] = this.flags[prev] | FLAG_NEAR;
                }
                prev = i;
            }
        }
    }
    computeDirections(nearLimit) {
        const nearLimit2 = 2 * nearLimit - 1;
        for (let c = 0; c < this.contourCount; c++) {
            const cFirst = this.contourFirst[c];
            const cLast = this.contourLast[c];
            let firstIx = cFirst;
            let ix = firstIx;
            let prevIx = ix <= cFirst ? cLast : ix - 1;
            while (prevIx !== firstIx) {
                const outX = this.fx[ix] - this.fx[prevIx];
                const outY = this.fy[ix] - this.fy[prevIx];
                if (Math.abs(outX) + Math.abs(outY) >= nearLimit2)
                    break;
                ix = prevIx;
                prevIx = ix <= cFirst ? cLast : ix - 1;
            }
            firstIx = ix;
            this.u[firstIx] = firstIx;
            this.v[firstIx] = firstIx;
            let nextIx = firstIx;
            ix = firstIx;
            let outX = 0;
            let outY = 0;
            for (;;) {
                const pointIx = nextIx;
                nextIx = pointIx >= cLast ? cFirst : pointIx + 1;
                outX += this.fx[nextIx] - this.fx[pointIx];
                outY += this.fy[nextIx] - this.fy[pointIx];
                if (Math.abs(outX) + Math.abs(outY) < nearLimit) {
                    this.flags[nextIx] = this.flags[nextIx] | FLAG_WEAK_INTERPOLATION;
                    if (nextIx === firstIx)
                        break;
                    continue;
                }
                const outDir = computeDirection(outX, outY);
                this.inDir[nextIx] = outDir;
                this.v[nextIx] = ix;
                this.u[ix] = nextIx;
                this.outDir[ix] = outDir;
                let interIx = ix >= cLast ? cFirst : ix + 1;
                while (interIx !== nextIx) {
                    this.inDir[interIx] = outDir;
                    this.outDir[interIx] = outDir;
                    interIx = interIx >= cLast ? cFirst : interIx + 1;
                }
                ix = nextIx;
                this.u[ix] = firstIx;
                this.v[firstIx] = ix;
                outX = 0;
                outY = 0;
                if (nextIx === firstIx)
                    break;
            }
        }
    }
    simplifyTopology() {
        const n = this.pointCount;
        for (let i = 0; i < n; i++) {
            if ((this.flags[i] & FLAG_WEAK_INTERPOLATION) !== 0)
                continue;
            if (this.inDir[i] === DIR_NONE && this.outDir[i] === DIR_NONE) {
                const uIx = this.u[i];
                const vIx = this.v[i];
                const px = this.fx[i];
                const py = this.fy[i];
                const inX = px - this.fx[vIx];
                const inY = py - this.fy[vIx];
                const outX = this.fx[uIx] - px;
                const outY = this.fy[uIx] - py;
                if ((inX ^ outX) >= 0 && (inY ^ outY) >= 0) {
                    this.flags[i] = this.flags[i] | FLAG_WEAK_INTERPOLATION;
                    this.u[vIx] = uIx;
                    this.v[uIx] = vIx;
                }
            }
        }
    }
    checkRemainingWeakPoints() {
        const n = this.pointCount;
        for (let i = 0; i < n; i++) {
            const flag = this.flags[i];
            if ((flag & FLAG_WEAK_INTERPOLATION) !== 0)
                continue;
            let makeWeak = false;
            const inD = this.inDir[i];
            const outD = this.outDir[i];
            if ((flag & FLAG_ON) === 0) {
                makeWeak = true;
            }
            else if (outD === inD) {
                if (outD !== DIR_NONE) {
                    makeWeak = true;
                }
                else {
                    const uIx = this.u[i];
                    const vIx = this.v[i];
                    const px = this.fx[i];
                    const py = this.fy[i];
                    if (isCornerFlatJit(px - this.fx[vIx], py - this.fy[vIx], this.fx[uIx] - px, this.fy[uIx] - py)) {
                        makeWeak = true;
                        this.u[vIx] = uIx;
                        this.v[uIx] = vIx;
                    }
                }
            }
            else if (inD + outD === 0) {
                makeWeak = true;
            }
            if (makeWeak)
                this.flags[i] = flag | FLAG_WEAK_INTERPOLATION;
        }
    }
    computeOrientation() {
        this.orientation = ORIENTATION_NONE;
        if (this.pointCount === 0)
            return;
        let area = 0;
        for (let c = 0; c < this.contourCount; c++) {
            const first = this.contourFirst[c];
            const last = this.contourLast[c];
            let prevX = this.fx[last];
            let prevY = this.fy[last];
            for (let i = first; i <= last; i++) {
                const x = this.fx[i];
                const y = this.fy[i];
                area += (y - prevY) * (x + prevX);
                prevX = x;
                prevY = y;
            }
        }
        if (area < 0)
            this.orientation = ORIENTATION_CCW;
        else if (area > 0)
            this.orientation = ORIENTATION_CW;
    }
}
