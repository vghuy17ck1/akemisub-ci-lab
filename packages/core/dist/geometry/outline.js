import { mulFix, TAG_CONIC, TAG_CUBIC, TAG_ON } from '@akemisub/text';
export const OUTLINE_LINE_SEGMENT = 1;
export const OUTLINE_QUADRATIC_SPLINE = 2;
export const OUTLINE_CUBIC_SPLINE = 3;
export const OUTLINE_CONTOUR_END = 4;
export const OUTLINE_COUNT_MASK = 3;
export const OUTLINE_MAX = (1 << 28) - 1;
export const STROKER_PRECISION = 16;
/** @frameLoop */
export function resetRect(r) {
    r.xMin = OUTLINE_MAX;
    r.yMin = OUTLINE_MAX;
    r.xMax = -OUTLINE_MAX;
    r.yMax = -OUTLINE_MAX;
}
/** @frameLoop */
export function zeroRect(r) {
    r.xMin = 0;
    r.yMin = 0;
    r.xMax = 0;
    r.yMax = 0;
}
/** @frameLoop */
export function isEmptyRect(r) {
    return r.xMin >= r.xMax || r.yMin >= r.yMax;
}
export class AssOutline {
    pointsX;
    pointsY;
    segments;
    nPoints = 0;
    nSegments = 0;
    constructor(initialPoints = 64, initialSegments = 64) {
        this.pointsX = new Int32Array(initialPoints);
        this.pointsY = new Int32Array(initialPoints);
        this.segments = new Uint8Array(initialSegments);
    }
    /** @frameLoop */
    clear() {
        this.nPoints = 0;
        this.nSegments = 0;
    }
    ensure(points, segments) {
        if (points > this.pointsX.length) {
            let cap = this.pointsX.length || 64;
            while (cap < points)
                cap <<= 1;
            const nextX = new Int32Array(cap);
            const nextY = new Int32Array(cap);
            nextX.set(this.pointsX.subarray(0, this.nPoints));
            nextY.set(this.pointsY.subarray(0, this.nPoints));
            this.pointsX = nextX;
            this.pointsY = nextY;
        }
        if (segments > this.segments.length) {
            let cap = this.segments.length || 64;
            while (cap < segments)
                cap <<= 1;
            const nextS = new Uint8Array(cap);
            nextS.set(this.segments.subarray(0, this.nSegments));
            this.segments = nextS;
        }
    }
    /** Replaces the arrays with zeroed ones of exactly this size. The points and segments are lost. */
    allocateExact(points, segments) {
        this.pointsX = new Int32Array(points);
        this.pointsY = new Int32Array(points);
        this.segments = new Uint8Array(segments);
        this.nPoints = 0;
        this.nSegments = 0;
    }
    /** @frameLoop */
    hasCapacity(points, segments) {
        return points <= this.pointsX.length && segments <= this.segments.length;
    }
    /** @frameLoop */
    pushPoint(x, y) {
        if (this.nPoints >= this.pointsX.length)
            return false;
        this.pointsX[this.nPoints] = x | 0;
        this.pointsY[this.nPoints] = y | 0;
        this.nPoints++;
        return true;
    }
    /** @frameLoop */
    pushSegment(seg) {
        if (this.nSegments >= this.segments.length)
            return false;
        this.segments[this.nSegments++] = seg;
        return true;
    }
    /** @frameLoop */
    addRect(x0, y0, x1, y1) {
        if (this.nPoints + 4 > this.pointsX.length || this.nSegments + 4 > this.segments.length) {
            return false;
        }
        const p = this.nPoints;
        const s = this.nSegments;
        const px = this.pointsX;
        const py = this.pointsY;
        const seg = this.segments;
        px[p] = x0;
        py[p] = y0;
        px[p + 1] = x1;
        py[p + 1] = y0;
        px[p + 2] = x1;
        py[p + 2] = y1;
        px[p + 3] = x0;
        py[p + 3] = y1;
        seg[s] = OUTLINE_LINE_SEGMENT;
        seg[s + 1] = OUTLINE_LINE_SEGMENT;
        seg[s + 2] = OUTLINE_LINE_SEGMENT;
        seg[s + 3] = OUTLINE_LINE_SEGMENT | OUTLINE_CONTOUR_END;
        this.nPoints = p + 4;
        this.nSegments = s + 4;
        return true;
    }
    /** @frameLoop */
    updateCbox(cbox) {
        const px = this.pointsX;
        const py = this.pointsY;
        const n = this.nPoints;
        let xMin = cbox.xMin;
        let xMax = cbox.xMax;
        let yMin = cbox.yMin;
        let yMax = cbox.yMax;
        for (let i = 0; i < n; i++) {
            const x = px[i];
            const y = py[i];
            if (x < xMin)
                xMin = x;
            if (x > xMax)
                xMax = x;
            if (y < yMin)
                yMin = y;
            if (y > yMax)
                yMax = y;
        }
        cbox.xMin = xMin;
        cbox.xMax = xMax;
        cbox.yMin = yMin;
        cbox.yMax = yMax;
    }
    /** @frameLoop */
    rotate90(offsX, offsY) {
        const px = this.pointsX;
        const py = this.pointsY;
        const n = this.nPoints;
        for (let i = 0; i < n; i++) {
            const nx = py[i] + offsX;
            const ny = -px[i] + offsY;
            if (nx < -OUTLINE_MAX || nx > OUTLINE_MAX || ny < -OUTLINE_MAX || ny > OUTLINE_MAX) {
                return false;
            }
            px[i] = nx;
            py[i] = ny;
        }
        return true;
    }
    /** @frameLoop */
    scalePow2From(src, scaleOrdX, scaleOrdY) {
        if (!this.hasCapacity(src.nPoints, src.nSegments))
            return false;
        const n = src.nPoints;
        const spx = src.pointsX;
        const spy = src.pointsY;
        const dpx = this.pointsX;
        const dpy = this.pointsY;
        // ass_outline_scale_pow2: positive orders are limited so the result stays in range
        const limX = scaleOrdX > 0 ? (scaleOrdX < 32 ? OUTLINE_MAX >> scaleOrdX : 0) : OUTLINE_MAX;
        const limY = scaleOrdY > 0 ? (scaleOrdY < 32 ? OUTLINE_MAX >> scaleOrdY : 0) : OUTLINE_MAX;
        if (!limX || !limY)
            return false;
        // a negative order shifts right, which floors like libass; 31 gives the same 0 or -1 as 32
        const upX = scaleOrdX > 0 ? scaleOrdX : 0;
        const upY = scaleOrdY > 0 ? scaleOrdY : 0;
        const downX = scaleOrdX < 0 ? Math.min(-scaleOrdX, 31) : 0;
        const downY = scaleOrdY < 0 ? Math.min(-scaleOrdY, 31) : 0;
        for (let i = 0; i < n; i++) {
            const sx = spx[i];
            const sy = spy[i];
            if (sx < -limX || sx > limX || sy < -limY || sy > limY)
                return false;
            dpx[i] = (sx << upX) >> downX;
            dpy[i] = (sy << upY) >> downY;
        }
        const ns = src.nSegments;
        const ss = src.segments;
        const ds = this.segments;
        for (let i = 0; i < ns; i++)
            ds[i] = ss[i];
        this.nPoints = n;
        this.nSegments = ns;
        return true;
    }
    /** @frameLoop */
    copyFrom(src) {
        if (!this.hasCapacity(src.nPoints, src.nSegments))
            return false;
        const n = src.nPoints;
        const spx = src.pointsX;
        const spy = src.pointsY;
        const dpx = this.pointsX;
        const dpy = this.pointsY;
        for (let i = 0; i < n; i++) {
            dpx[i] = spx[i];
            dpy[i] = spy[i];
        }
        const ns = src.nSegments;
        const ss = src.segments;
        const ds = this.segments;
        for (let i = 0; i < ns; i++)
            ds[i] = ss[i];
        this.nPoints = n;
        this.nSegments = ns;
        return true;
    }
    clone() {
        const out = new AssOutline(Math.max(1, this.nPoints), Math.max(1, this.nSegments));
        out.copyFrom(this);
        return out;
    }
}
// ass_outline_convert in libass/ass_outline.c
export function convertFromGlyphOutline(dst, src) {
    dst.clear();
    if (src.contourCount === 0 || src.pointCount === 0)
        return true;
    dst.ensure(src.pointCount * 2, src.pointCount);
    const sx = src.x;
    const sy = src.y;
    const st = src.tags;
    const ends = src.contourEnds;
    let first = 0;
    for (let c = 0; c < src.contourCount; c++) {
        const last = ends[c];
        if (last < first || last >= src.pointCount)
            return false;
        // ass_outline_convert skips contours of one or two points from broken fonts
        if (last - first < 2) {
            first = last + 1;
            continue;
        }
        for (let k = first; k <= last; k++) {
            const px = sx[k];
            const py = -sy[k];
            if (px < -OUTLINE_MAX || px > OUTLINE_MAX || py < -OUTLINE_MAX || py > OUTLINE_MAX) {
                dst.clear();
                return false;
            }
        }
        const firstTag = st[first] & 3;
        if (firstTag === TAG_CUBIC) {
            dst.clear();
            return false;
        }
        let i;
        let endIdx = last;
        if (firstTag === TAG_CONIC) {
            const lastTag = st[last] & 3;
            if (lastTag === TAG_ON) {
                if (!dst.pushPoint(sx[last], -sy[last]))
                    return false;
                i = first;
                endIdx = last - 1;
            }
            else if (lastTag === TAG_CONIC) {
                const mx = (sx[first] + sx[last]) >> 1;
                const my = (-sy[first] - sy[last]) >> 1;
                if (!dst.pushPoint(mx, my))
                    return false;
                i = first;
            }
            else {
                dst.clear();
                return false;
            }
        }
        else {
            if (!dst.pushPoint(sx[first], -sy[first]))
                return false;
            i = first + 1;
        }
        let closed = false;
        while (i <= endIdx) {
            const tag = st[i] & 3;
            if (tag === TAG_ON) {
                if (!dst.pushSegment(OUTLINE_LINE_SEGMENT))
                    return false;
                if (!dst.pushPoint(sx[i], -sy[i]))
                    return false;
                i++;
            }
            else if (tag === TAG_CONIC) {
                let cx = sx[i];
                let cy = -sy[i];
                i++;
                while (i <= endIdx && (st[i] & 3) === TAG_CONIC) {
                    const nx = sx[i];
                    const ny = -sy[i];
                    if (!dst.pushSegment(OUTLINE_QUADRATIC_SPLINE))
                        return false;
                    if (!dst.pushPoint(cx, cy))
                        return false;
                    if (!dst.pushPoint((cx + nx) >> 1, (cy + ny) >> 1))
                        return false;
                    cx = nx;
                    cy = ny;
                    i++;
                }
                if (i <= endIdx) {
                    if ((st[i] & 3) !== TAG_ON) {
                        dst.clear();
                        return false;
                    }
                    if (!dst.pushSegment(OUTLINE_QUADRATIC_SPLINE))
                        return false;
                    if (!dst.pushPoint(cx, cy))
                        return false;
                    if (!dst.pushPoint(sx[i], -sy[i]))
                        return false;
                    i++;
                }
                else {
                    if (!dst.pushPoint(cx, cy))
                        return false;
                    if (!dst.pushSegment(OUTLINE_QUADRATIC_SPLINE | OUTLINE_CONTOUR_END))
                        return false;
                    closed = true;
                    break;
                }
            }
            else {
                if (i + 1 > endIdx || (st[i + 1] & 3) !== TAG_CUBIC) {
                    dst.clear();
                    return false;
                }
                const c1x = sx[i];
                const c1y = -sy[i];
                const c2x = sx[i + 1];
                const c2y = -sy[i + 1];
                i += 2;
                if (i <= endIdx) {
                    if ((st[i] & 3) !== TAG_ON) {
                        dst.clear();
                        return false;
                    }
                    if (!dst.pushSegment(OUTLINE_CUBIC_SPLINE))
                        return false;
                    if (!dst.pushPoint(c1x, c1y))
                        return false;
                    if (!dst.pushPoint(c2x, c2y))
                        return false;
                    if (!dst.pushPoint(sx[i], -sy[i]))
                        return false;
                    i++;
                }
                else {
                    if (!dst.pushPoint(c1x, c1y))
                        return false;
                    if (!dst.pushPoint(c2x, c2y))
                        return false;
                    if (!dst.pushSegment(OUTLINE_CUBIC_SPLINE | OUTLINE_CONTOUR_END))
                        return false;
                    closed = true;
                    break;
                }
            }
        }
        if (!closed) {
            if (!dst.pushSegment(OUTLINE_LINE_SEGMENT | OUTLINE_CONTOUR_END))
                return false;
        }
        first = last + 1;
    }
    return true;
}
/** @frameLoop */
export function italicizeGlyphOutline(outline, isPostScript) {
    // ass_glyph_italicize in libass/ass_font.c
    const xy = isPostScript ? 0x02d24 : 0x05700;
    const x = outline.x;
    const y = outline.y;
    const n = outline.pointCount;
    for (let i = 0; i < n; i++) {
        x[i] = x[i] + mulFix(y[i], xy);
    }
}
