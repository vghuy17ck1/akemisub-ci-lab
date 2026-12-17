// TrueType glyf outlines scaled like FreeType's unhinted load (ttgload.c), ported from skrifa's
// glyf scaler (fontations, MIT), which matches FreeType point for point.
import { malformed } from './errors.js';
import { mulFix } from './fixed.js';
import { TAG_CONIC, TAG_ON } from './outline.js';
import { tag } from './tag.js';
const ARG_1_AND_2_ARE_WORDS = 0x1;
const ARGS_ARE_XY_VALUES = 0x2;
const WE_HAVE_A_SCALE = 0x8;
const MORE_COMPONENTS = 0x20;
const WE_HAVE_AN_X_AND_Y_SCALE = 0x40;
const WE_HAVE_A_TWO_BY_TWO = 0x80;
const USE_MY_METRICS = 0x200;
const SCALED_COMPONENT_OFFSET = 0x800;
const UNSCALED_COMPONENT_OFFSET = 0x1000;
const HAVE_TRANSFORM = WE_HAVE_A_SCALE | WE_HAVE_AN_X_AND_Y_SCALE | WE_HAVE_A_TWO_BY_TWO;
// FreeType's TT_MAX_COMPOSITE_RECURSE.
const MAX_DEPTH = 5;
export class GlyfOutlines {
    face;
    view;
    glyf;
    glyfLength;
    loca;
    locaCount;
    longLoca;
    loc = new Int32Array(2);
    constructor(face) {
        this.face = face;
        this.view = face.view;
        this.glyf = face.tableOffset(tag('glyf'));
        this.glyfLength = face.tableLength(tag('glyf'));
        this.loca = face.tableOffset(tag('loca'));
        this.longLoca = face.head.indexToLocFormat !== 0;
        this.locaCount = Math.floor(face.tableLength(tag('loca')) / (this.longLoca ? 4 : 2));
    }
    /** Byte range of a glyph inside glyf as [start, length], length 0 for empty glyphs. */
    location(glyph, out) {
        out[0] = 0;
        out[1] = 0;
        if (glyph + 1 >= this.locaCount)
            return;
        const v = this.view;
        let start;
        let end;
        if (this.longLoca) {
            start = v.getUint32(this.loca + glyph * 4);
            end = v.getUint32(this.loca + glyph * 4 + 4);
        }
        else {
            start = v.getUint16(this.loca + glyph * 2) * 2;
            end = v.getUint16(this.loca + glyph * 2 + 2) * 2;
        }
        // tt_face_get_location: drop entries past glyf, except a too-long last one.
        if (start > this.glyfLength)
            return;
        if (end > this.glyfLength) {
            if (glyph !== this.locaCount - 2)
                return;
            end = this.glyfLength;
        }
        if (end <= start || end - start < 10)
            return;
        out[0] = this.glyf + start;
        out[1] = end - start;
    }
    /** glyf header bounds [xMin, yMin, xMax, yMax], zeros for empty glyphs. */
    headerBounds(glyph, out) {
        const loc = this.loc;
        this.location(glyph, loc);
        if (loc[1] === 0) {
            out.fill(0, 0, 4);
            return;
        }
        const at = loc[0];
        out[0] = this.view.getInt16(at + 2);
        out[1] = this.view.getInt16(at + 4);
        out[2] = this.view.getInt16(at + 6);
        out[3] = this.view.getInt16(at + 8);
    }
    /** The glyph whose hmtx and bounds give the metrics, following USE_MY_METRICS. */
    metricsGlyph(glyph, depth = 0) {
        const loc = this.loc;
        this.location(glyph, loc);
        const at = loc[0];
        if (loc[1] === 0 || this.view.getInt16(at) >= 0 || depth > MAX_DEPTH)
            return glyph;
        let result = glyph;
        let p = at + 10;
        const v = this.view;
        for (;;) {
            const flags = v.getUint16(p);
            const component = v.getUint16(p + 2);
            if (flags & USE_MY_METRICS)
                result = this.metricsGlyph(component, depth + 1);
            p += componentSize(flags);
            if (!(flags & MORE_COMPONENTS))
                break;
        }
        return result;
    }
    load(glyph, xScale, yScale, out) {
        this.loadGlyph(glyph, xScale, yScale, out, 0);
        // TT_Load_Glyph moves the origin to phantom point pp1 (xMin - lsb of the metrics glyph).
        const pp1 = mulFix(this.phantomX(glyph), xScale);
        if (pp1 !== 0) {
            const xs = out.x;
            for (let i = 0; i < out.pointCount; i++)
                xs[i] = xs[i] - pp1;
        }
    }
    /** Unscaled x of phantom point pp1: xMin minus lsb, following USE_MY_METRICS. */
    phantomX(glyph) {
        const metrics = this.metricsGlyph(glyph);
        this.location(metrics, this.loc);
        const xMin = this.loc[1] === 0 ? 0 : this.view.getInt16(this.loc[0] + 2);
        return xMin - this.face.leftSideBearing(metrics);
    }
    loadGlyph(glyph, xScale, yScale, out, depth) {
        if (depth > MAX_DEPTH)
            throw malformed('glyf', `composite glyph ${glyph} nests too deep`);
        const loc = this.loc;
        this.location(glyph, loc);
        if (loc[1] === 0)
            return;
        const at = loc[0];
        const end = at + loc[1];
        const contours = this.view.getInt16(at);
        if (contours >= 0)
            this.loadSimple(glyph, at, end, contours, xScale, yScale, out);
        else
            this.loadComposite(glyph, at, end, xScale, yScale, out, depth);
    }
    loadSimple(glyph, at, end, contours, xScale, yScale, out) {
        if (contours === 0)
            return;
        const v = this.view;
        let p = at + 10;
        if (p + contours * 2 + 2 > end)
            throw malformed('glyf', `glyph ${glyph} is truncated`);
        const base = out.pointCount;
        let points = 0;
        let last = -1;
        out.reserve(0, contours);
        for (let c = 0; c < contours; c++) {
            const e = v.getUint16(p);
            p += 2;
            if (e < last)
                throw malformed('glyf', `glyph ${glyph} has unordered contours`);
            last = e;
            out.contourEnds[out.contourCount + c] = base + e;
        }
        points = last + 1;
        const insLength = v.getUint16(p);
        p += 2 + insLength;
        out.reserve(points, 0);
        const tags = out.tags;
        // Flags, with repeats.
        for (let i = 0; i < points;) {
            if (p >= end)
                throw malformed('glyf', `glyph ${glyph} flags are truncated`);
            const flag = v.getUint8(p++);
            let repeat = 1;
            if (flag & 8) {
                if (p >= end)
                    throw malformed('glyf', `glyph ${glyph} flags are truncated`);
                repeat += v.getUint8(p++);
            }
            for (let r = 0; r < repeat && i < points; r++)
                tags[base + i++] = flag;
        }
        // Coordinates are deltas; short ones carry their sign in the flag.
        const xs = out.x;
        const ys = out.y;
        let x = 0;
        for (let i = 0; i < points; i++) {
            const flag = tags[base + i];
            if (flag & 2) {
                if (p >= end)
                    throw malformed('glyf', `glyph ${glyph} x is truncated`);
                const d = v.getUint8(p++);
                x += flag & 16 ? d : -d;
            }
            else if (!(flag & 16)) {
                if (p + 2 > end)
                    throw malformed('glyf', `glyph ${glyph} x is truncated`);
                x += v.getInt16(p);
                p += 2;
            }
            xs[base + i] = x;
        }
        let y = 0;
        for (let i = 0; i < points; i++) {
            const flag = tags[base + i];
            if (flag & 4) {
                if (p >= end)
                    throw malformed('glyf', `glyph ${glyph} y is truncated`);
                const d = v.getUint8(p++);
                y += flag & 32 ? d : -d;
            }
            else if (!(flag & 32)) {
                if (p + 2 > end)
                    throw malformed('glyf', `glyph ${glyph} y is truncated`);
                y += v.getInt16(p);
                p += 2;
            }
            ys[base + i] = y;
        }
        for (let i = base; i < base + points; i++) {
            tags[i] = tags[i] & 1 ? TAG_ON : TAG_CONIC;
            xs[i] = mulFix(xs[i], xScale);
            ys[i] = mulFix(ys[i], yScale);
        }
        out.pointCount = base + points;
        out.contourCount += contours;
    }
    loadComposite(glyph, at, end, xScale, yScale, out, depth) {
        const v = this.view;
        const pointBase = out.pointCount;
        let p = at + 10;
        for (;;) {
            if (p + 4 > end)
                throw malformed('glyf', `glyph ${glyph} components are truncated`);
            const flags = v.getUint16(p);
            const component = v.getUint16(p + 2);
            p += 4;
            let arg1;
            let arg2;
            const xy = (flags & ARGS_ARE_XY_VALUES) !== 0;
            if (flags & ARG_1_AND_2_ARE_WORDS) {
                arg1 = xy ? v.getInt16(p) : v.getUint16(p);
                arg2 = xy ? v.getInt16(p + 2) : v.getUint16(p + 2);
                p += 4;
            }
            else {
                arg1 = xy ? v.getInt8(p) : v.getUint8(p);
                arg2 = xy ? v.getInt8(p + 1) : v.getUint8(p + 1);
                p += 2;
            }
            // F2Dot14 to 16.16.
            let xx = 0x10000;
            let yx = 0;
            let xyM = 0;
            let yy = 0x10000;
            if (flags & WE_HAVE_A_SCALE) {
                xx = yy = v.getInt16(p) * 4;
                p += 2;
            }
            else if (flags & WE_HAVE_AN_X_AND_Y_SCALE) {
                xx = v.getInt16(p) * 4;
                yy = v.getInt16(p + 2) * 4;
                p += 4;
            }
            else if (flags & WE_HAVE_A_TWO_BY_TWO) {
                xx = v.getInt16(p) * 4;
                yx = v.getInt16(p + 2) * 4;
                xyM = v.getInt16(p + 4) * 4;
                yy = v.getInt16(p + 6) * 4;
                p += 8;
            }
            if (p > end)
                throw malformed('glyf', `glyph ${glyph} components are truncated`);
            const start = out.pointCount;
            this.loadGlyph(component, xScale, yScale, out, depth + 1);
            const stop = out.pointCount;
            const xs = out.x;
            const ys = out.y;
            if (flags & HAVE_TRANSFORM) {
                for (let i = start; i < stop; i++) {
                    const px = xs[i];
                    const py = ys[i];
                    xs[i] = mulFix(px, xx) + mulFix(py, xyM);
                    ys[i] = mulFix(px, yx) + mulFix(py, yy);
                }
            }
            let dx;
            let dy;
            if (xy) {
                dx = arg1;
                dy = arg2;
                if (flags & HAVE_TRANSFORM &&
                    (flags & (SCALED_COMPONENT_OFFSET | UNSCALED_COMPONENT_OFFSET)) ===
                        SCALED_COMPONENT_OFFSET) {
                    // FreeType's guess at Apple's scaled offsets.
                    dx = mulFix(dx, approxHypot(xx, xyM));
                    dy = mulFix(dy, approxHypot(yy, yx));
                }
                dx = mulFix(dx, xScale);
                dy = mulFix(dy, yScale);
            }
            else {
                const basePoint = pointBase + arg1;
                const componentPoint = start + arg2;
                if (basePoint >= start || componentPoint >= stop) {
                    throw malformed('glyf', `glyph ${glyph} anchors to a missing point`);
                }
                dx = xs[basePoint] - xs[componentPoint];
                dy = ys[basePoint] - ys[componentPoint];
            }
            if (dx !== 0 || dy !== 0) {
                for (let i = start; i < stop; i++) {
                    xs[i] = xs[i] + dx;
                    ys[i] = ys[i] + dy;
                }
            }
            if (!(flags & MORE_COMPONENTS))
                break;
        }
    }
}
function componentSize(flags) {
    let size = 4 + (flags & ARG_1_AND_2_ARE_WORDS ? 4 : 2);
    if (flags & WE_HAVE_A_SCALE)
        size += 2;
    else if (flags & WE_HAVE_AN_X_AND_Y_SCALE)
        size += 4;
    else if (flags & WE_HAVE_A_TWO_BY_TWO)
        size += 8;
    return size;
}
function approxHypot(a, b) {
    a = Math.abs(a);
    b = Math.abs(b);
    return a > b ? a + ((3 * b) >> 3) : b + ((3 * a) >> 3);
}
