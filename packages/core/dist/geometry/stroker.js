import { OUTLINE_CONTOUR_END, OUTLINE_COUNT_MASK, OUTLINE_CUBIC_SPLINE, OUTLINE_LINE_SEGMENT, OUTLINE_MAX, OUTLINE_QUADRATIC_SPLINE, } from './outline.js';
const MAX_SUBDIV = 15;
const CIRCLE_NORMALS_X = new Float64Array([1, 0, -1, 0]);
const CIRCLE_NORMALS_Y = new Float64Array([0, 1, 0, -1]);
const FLAG_INTERSECTION = 1;
const FLAG_ZERO_0 = 2;
const FLAG_ZERO_1 = 4;
const FLAG_CLIP_0 = 8;
const FLAG_CLIP_1 = 16;
const FLAG_DIR_2 = 32;
const FLAG_COUNT = 6;
const MASK_INTERSECTION = FLAG_INTERSECTION << FLAG_COUNT;
const MASK_ZERO_0 = FLAG_ZERO_0 << FLAG_COUNT;
const MASK_ZERO_1 = FLAG_ZERO_1 << FLAG_COUNT;
const MASK_CLIP_0 = FLAG_CLIP_0 << FLAG_COUNT;
const MASK_CLIP_1 = FLAG_CLIP_1 << FLAG_COUNT;
// ass_outline_stroke in libass/ass_outline.c
export class OutlineStroker {
    result0;
    result1;
    contourFirst0 = 0;
    contourFirst1 = 0;
    xbord = 0;
    ybord = 0;
    xscale = 0;
    yscale = 0;
    eps = 16;
    contourStart = true;
    firstSkip = 0;
    lastSkip = 0;
    firstNormalX = 0;
    firstNormalY = 0;
    lastNormalX = 0;
    lastNormalY = 0;
    firstPointX = 0;
    firstPointY = 0;
    lastPointX = 0;
    lastPointY = 0;
    mergeCos = 0;
    splitCos = 0;
    minLen = 0;
    errQ = 0;
    errC = 0;
    errA = 0;
    arcMul = new Float64Array(MAX_SUBDIV + 1);
    estResult0X = 0;
    estResult0Y = 0;
    estResult1X = 0;
    estResult1Y = 0;
    stroke(result0, result1, path, xbord, ybord, eps) {
        result0.clear();
        result1.clear();
        result0.ensure(Math.max(16, path.nPoints * 2), Math.max(16, path.nSegments * 2));
        result1.ensure(Math.max(16, path.nPoints * 2), Math.max(16, path.nSegments * 2));
        const rad = Math.max(xbord, ybord);
        if (rad < eps || rad > OUTLINE_MAX || path.nPoints === 0)
            return true;
        this.result0 = result0;
        this.result1 = result1;
        this.contourFirst0 = 0;
        this.contourFirst1 = 0;
        this.xbord = xbord;
        this.ybord = ybord;
        this.xscale = 1.0 / Math.max(eps, xbord);
        this.yscale = 1.0 / Math.max(eps, ybord);
        this.eps = eps;
        this.contourStart = true;
        const relErr = eps / rad;
        this.mergeCos = 1 - relErr;
        const e = Math.sqrt(2 * relErr);
        this.splitCos = 1 + 8 * relErr - 4 * (1 + relErr) * e;
        this.minLen = relErr / 4;
        this.errQ = 8 * (1 + relErr) * (1 + relErr);
        this.errC = 390 * relErr * relErr;
        this.errA = e;
        const px = path.pointsX;
        const py = path.pointsY;
        const segs = path.segments;
        const nSegs = path.nSegments;
        let start = 0;
        let cur = 0;
        for (let i = 0; i < nSegs; i++) {
            if (start === cur) {
                this.lastPointX = px[start];
                this.lastPointY = py[start];
            }
            const seg = segs[i];
            const n = seg & OUTLINE_COUNT_MASK;
            cur += n;
            let endIdx = cur;
            if (seg & OUTLINE_CONTOUR_END) {
                endIdx = start;
                start = cur;
            }
            if (n === OUTLINE_LINE_SEGMENT) {
                if (!this.addLine(px[endIdx], py[endIdx], 3))
                    return false;
            }
            else if (n === OUTLINE_QUADRATIC_SPLINE) {
                if (!this.addQuadratic(px[cur - 1], py[cur - 1], px[endIdx], py[endIdx], 3)) {
                    return false;
                }
            }
            else if (n === OUTLINE_CUBIC_SPLINE) {
                if (!this.addCubic(px[cur - 2], py[cur - 2], px[cur - 1], py[cur - 1], px[endIdx], py[endIdx], 3)) {
                    return false;
                }
            }
            else {
                return false;
            }
            if (start === cur && !this.closeContour(3))
                return false;
        }
        return true;
    }
    emitPoint(ptX, ptY, offsX, offsY, segment, dir) {
        const dx = (this.xbord * offsX) | 0;
        const dy = (this.ybord * offsY) | 0;
        if (dir & 1 && !OutlineStroker.add(this.result0, ptX + dx, ptY + dy, segment))
            return false;
        return !(dir & 2) || OutlineStroker.add(this.result1, ptX - dx, ptY - dy, segment);
    }
    static add(out, x, y, segment) {
        if (x > OUTLINE_MAX || x < -OUTLINE_MAX || y > OUTLINE_MAX || y < -OUTLINE_MAX)
            return false;
        const n = out.nPoints;
        const k = out.nSegments;
        if (n >= out.pointsX.length || k >= out.segments.length)
            out.ensure(n + 1, k + 1);
        out.pointsX[n] = x;
        out.pointsY[n] = y;
        out.nPoints = n + 1;
        if (segment) {
            out.segments[k] = segment;
            out.nSegments = k + 1;
        }
        return true;
    }
    fixFirstPoint(ptX, ptY, offsX, offsY, dir) {
        const dx = Math.trunc(this.xbord * offsX) | 0;
        const dy = Math.trunc(this.ybord * offsY) | 0;
        if (dir & 1) {
            this.result0.pointsX[this.contourFirst0] = ptX + dx;
            this.result0.pointsY[this.contourFirst0] = ptY + dy;
        }
        if (dir & 2) {
            this.result1.pointsX[this.contourFirst1] = ptX - dx;
            this.result1.pointsY[this.contourFirst1] = ptY - dy;
        }
    }
    processArc(ptX, ptY, n0x, n0y, n1x, n1y, pos, level, dir) {
        const mul = this.arcMul[pos + level];
        const cx = (n0x + n1x) * mul;
        const cy = (n0y + n1y) * mul;
        if (level > 0) {
            return (this.processArc(ptX, ptY, n0x, n0y, cx, cy, pos, level - 1, dir) &&
                this.processArc(ptX, ptY, cx, cy, n1x, n1y, pos, level - 1, dir));
        }
        return (this.emitPoint(ptX, ptY, n0x, n0y, OUTLINE_QUADRATIC_SPLINE, dir) &&
            this.emitPoint(ptX, ptY, cx, cy, 0, dir));
    }
    drawArc(ptX, ptY, n0x, n0y, n1x, n1y, c, dir) {
        let smallAngle = true;
        let cx = 0;
        let cy = 0;
        if (c < 0) {
            let mul = dir & 2 ? -Math.sqrt(0.5) : Math.sqrt(0.5);
            mul /= Math.sqrt(1 - c);
            cx = (n1y - n0y) * mul;
            cy = (n0x - n1x) * mul;
            c = Math.sqrt(Math.max(0, 0.5 + 0.5 * c));
            smallAngle = false;
        }
        let pos = MAX_SUBDIV;
        while (c < this.splitCos && pos > 0) {
            const m = Math.sqrt(0.5) / Math.sqrt(1 + c);
            this.arcMul[pos] = m;
            c = (1 + c) * m;
            pos--;
        }
        this.arcMul[pos] = 1 / (1 + c);
        const levels = MAX_SUBDIV - pos;
        if (smallAngle) {
            return this.processArc(ptX, ptY, n0x, n0y, n1x, n1y, pos, levels, dir);
        }
        return (this.processArc(ptX, ptY, n0x, n0y, cx, cy, pos, levels, dir) &&
            this.processArc(ptX, ptY, cx, cy, n1x, n1y, pos, levels, dir));
    }
    drawCircle(ptX, ptY, dir) {
        let c = 0;
        let pos = MAX_SUBDIV;
        while (c < this.splitCos && pos > 0) {
            const m = Math.sqrt(0.5) / Math.sqrt(1 + c);
            this.arcMul[pos] = m;
            c = (1 + c) * m;
            pos--;
        }
        this.arcMul[pos] = 1 / (1 + c);
        const levels = MAX_SUBDIV - pos;
        for (let k = 0; k < 4; k++) {
            const kn = (k + 1) & 3;
            if (!this.processArc(ptX, ptY, CIRCLE_NORMALS_X[k], CIRCLE_NORMALS_Y[k], CIRCLE_NORMALS_X[kn], CIRCLE_NORMALS_Y[kn], pos, levels, dir)) {
                return false;
            }
        }
        return true;
    }
    startSegment(ptX, ptY, nx, ny, dir) {
        if (this.contourStart) {
            this.contourStart = false;
            this.firstSkip = 0;
            this.lastSkip = 0;
            this.firstNormalX = nx;
            this.firstNormalY = ny;
            this.lastNormalX = nx;
            this.lastNormalY = ny;
            this.firstPointX = ptX;
            this.firstPointY = ptY;
            return true;
        }
        const prevX = this.lastNormalX;
        const prevY = this.lastNormalY;
        const c = prevX * nx + prevY * ny;
        if (c > this.mergeCos) {
            const mul = 1 / (1 + c);
            this.lastNormalX = (prevX + nx) * mul;
            this.lastNormalY = (prevY + ny) * mul;
            return true;
        }
        this.lastNormalX = nx;
        this.lastNormalY = ny;
        const s = prevX * ny - prevY * nx;
        const skipDir = s < 0 ? 1 : 2;
        if (dir & skipDir) {
            if (!this.emitPoint(ptX, ptY, prevX, prevY, OUTLINE_LINE_SEGMENT, ~this.lastSkip & skipDir)) {
                return false;
            }
            if (!this.emitPoint(ptX, ptY, 0, 0, OUTLINE_LINE_SEGMENT, skipDir))
                return false;
        }
        this.lastSkip = skipDir;
        const remDir = dir & ~skipDir;
        return !remDir || this.drawArc(ptX, ptY, prevX, prevY, nx, ny, c, remDir);
    }
    emitFirstPoint(ptX, ptY, segment, dir) {
        this.lastSkip &= ~dir;
        return this.emitPoint(ptX, ptY, this.lastNormalX, this.lastNormalY, segment, dir);
    }
    prepareSkip(ptX, ptY, dir, first) {
        if (first) {
            this.firstSkip |= dir;
        }
        else if (!this.emitPoint(ptX, ptY, this.lastNormalX, this.lastNormalY, OUTLINE_LINE_SEGMENT, ~this.lastSkip & dir)) {
            return false;
        }
        this.lastSkip |= dir;
        return true;
    }
    addLine(pt1X, pt1Y, dir) {
        const dx = pt1X - this.lastPointX;
        const dy = pt1Y - this.lastPointY;
        if (dx > -this.eps && dx < this.eps && dy > -this.eps && dy < this.eps)
            return true;
        const derivX = dy * this.yscale;
        const derivY = -dx * this.xscale;
        const scale = 1 / Math.sqrt(derivX * derivX + derivY * derivY);
        const nx = derivX * scale;
        const ny = derivY * scale;
        if (!this.startSegment(this.lastPointX, this.lastPointY, nx, ny, dir))
            return false;
        if (!this.emitFirstPoint(this.lastPointX, this.lastPointY, OUTLINE_LINE_SEGMENT, dir)) {
            return false;
        }
        this.lastNormalX = nx;
        this.lastNormalY = ny;
        this.lastPointX = pt1X;
        this.lastPointY = pt1Y;
        return true;
    }
    estimateQuadraticError(c, s, n0x, n0y, n0Len, n1x, n1y, n1Len) {
        if (!((3 + c) * (3 + c) < this.errQ * (1 + c)))
            return false;
        const mul = 1 / (1 + c);
        const l0 = 2 * n0Len;
        const l1 = 2 * n1Len;
        const dot0 = l0 + n1Len * c;
        const crs0 = (l0 * mul - n1Len) * s;
        const dot1 = l1 + n0Len * c;
        const crs1 = (l1 * mul - n0Len) * s;
        if (!(Math.abs(crs0) < this.errA * dot0 && Math.abs(crs1) < this.errA * dot1))
            return false;
        this.estResult0X = (n0x + n1x) * mul;
        this.estResult0Y = (n0y + n1y) * mul;
        return true;
    }
    processQuadratic(p0x, p0y, p1x, p1y, p2x, p2y, d0x, d0y, d1x, d1y, n0x, n0y, n0Len, n1x, n1y, n1Len, dir, first) {
        const c = n0x * n1x + n0y * n1y;
        const s = n0x * n1y - n0y * n1x;
        let checkDir = dir;
        const skipDir = s < 0 ? 1 : 2;
        if (dir & skipDir) {
            const absS = Math.abs(s);
            const f0 = n0Len * c + n1Len;
            const f1 = n1Len * c + n0Len;
            const g0 = n0Len * absS;
            const g1 = n1Len * absS;
            if (f0 < absS && f1 < absS) {
                const d2 = (f0 * n1Len + f1 * n0Len) / 2;
                if (d2 < g0 && d2 < g1) {
                    if (!this.prepareSkip(p0x, p0y, skipDir, first))
                        return false;
                    if (f0 < 0 || f1 < 0) {
                        if (!this.emitPoint(p0x, p0y, 0, 0, OUTLINE_LINE_SEGMENT, skipDir) ||
                            !this.emitPoint(p2x, p2y, 0, 0, OUTLINE_LINE_SEGMENT, skipDir)) {
                            return false;
                        }
                    }
                    else {
                        const mul = f0 / absS;
                        if (!this.emitPoint(p0x, p0y, n0x * mul, n0y * mul, OUTLINE_LINE_SEGMENT, skipDir)) {
                            return false;
                        }
                    }
                    dir &= ~skipDir;
                    if (!dir) {
                        this.lastNormalX = n1x;
                        this.lastNormalY = n1y;
                        return true;
                    }
                }
                checkDir ^= skipDir;
            }
            else if (c + g0 < 1 && c + g1 < 1) {
                checkDir ^= skipDir;
            }
        }
        if (checkDir && this.estimateQuadraticError(c, s, n0x, n0y, n0Len, n1x, n1y, n1Len)) {
            if (!this.emitFirstPoint(p0x, p0y, OUTLINE_QUADRATIC_SPLINE, checkDir))
                return false;
            if (!this.emitPoint(p1x, p1y, this.estResult0X, this.estResult0Y, 0, checkDir))
                return false;
            dir &= ~checkDir;
            if (!dir) {
                this.lastNormalX = n1x;
                this.lastNormalY = n1y;
                return true;
            }
        }
        const n1xS = p0x + p1x;
        const n1yS = p0y + p1y;
        const n3xS = p1x + p2x;
        const n3yS = p1y + p2y;
        const midX = (n1xS + n3xS + 2) >> 2;
        const midY = (n1yS + n3yS + 2) >> 2;
        const q1x = n1xS >> 1;
        const q1y = n1yS >> 1;
        const q3x = n3xS >> 1;
        const q3y = n3yS >> 1;
        const nd0x = d0x / 2;
        const nd0y = d0y / 2;
        const nd2x = d1x / 2;
        const nd2y = d1y / 2;
        const nd1x = (nd0x + nd2x) / 2;
        const nd1y = (nd0y + nd2y) / 2;
        const len = Math.sqrt(nd1x * nd1x + nd1y * nd1y);
        if (len < this.minLen) {
            if (!this.emitFirstPoint(p0x, p0y, OUTLINE_LINE_SEGMENT, dir))
                return false;
            if (!this.startSegment(midX, midY, n1x, n1y, dir))
                return false;
            this.lastSkip &= ~dir;
            return this.emitPoint(midX, midY, n1x, n1y, OUTLINE_LINE_SEGMENT, dir);
        }
        const scale = 1 / len;
        const mx = nd1x * scale;
        const my = nd1y * scale;
        return (this.processQuadratic(p0x, p0y, q1x, q1y, midX, midY, nd0x, nd0y, nd1x, nd1y, n0x, n0y, n0Len / 2, mx, my, len, dir, first) &&
            this.processQuadratic(midX, midY, q3x, q3y, p2x, p2y, nd1x, nd1y, nd2x, nd2y, mx, my, len, n1x, n1y, n1Len / 2, dir, false));
    }
    addQuadratic(p1x, p1y, p2x, p2y, dir) {
        const dx0 = p1x - this.lastPointX;
        const dy0 = p1y - this.lastPointY;
        if (dx0 > -this.eps && dx0 < this.eps && dy0 > -this.eps && dy0 < this.eps) {
            return this.addLine(p2x, p2y, dir);
        }
        const dx1 = p2x - p1x;
        const dy1 = p2y - p1y;
        if (dx1 > -this.eps && dx1 < this.eps && dy1 > -this.eps && dy1 < this.eps) {
            return this.addLine(p2x, p2y, dir);
        }
        const p0x = this.lastPointX;
        const p0y = this.lastPointY;
        this.lastPointX = p2x;
        this.lastPointY = p2y;
        const d0x = dy0 * this.yscale;
        const d0y = -dx0 * this.xscale;
        const d1x = dy1 * this.yscale;
        const d1y = -dx1 * this.xscale;
        const len0 = Math.sqrt(d0x * d0x + d0y * d0y);
        const len1 = Math.sqrt(d1x * d1x + d1y * d1y);
        const scale0 = 1 / len0;
        const scale1 = 1 / len1;
        const n0x = d0x * scale0;
        const n0y = d0y * scale0;
        const n1x = d1x * scale1;
        const n1y = d1y * scale1;
        const first = this.contourStart;
        return (this.startSegment(p0x, p0y, n0x, n0y, dir) &&
            this.processQuadratic(p0x, p0y, p1x, p1y, p2x, p2y, d0x, d0y, d1x, d1y, n0x, n0y, len0, n1x, n1y, len1, dir, first));
    }
    estimateCubicError(c, s, dc0, dc1, ds0, ds1, n0x, n0y, n0Len, n1x, n1y, n1Len, checkFlags, dir) {
        const t = (ds0 + ds1) / (dc0 + dc1);
        const c1 = 1 + c;
        const ss = s * s;
        const ts = t * s;
        const tt = t * t;
        const ttc = tt * c1;
        const ttcc = ttc * c1;
        const w = 0.4;
        const f00 = 10 * w * (c - 1) + 9 * w * tt * c;
        const f01 = 2 * (c - 1) + 3 * tt + 2 * ts;
        const f02 = 2 * (c - 1) + 3 * tt - 2 * ts;
        const f10 = 18 * w * (ss - ttc * c);
        const f11 = 2 * ss - 6 * ttc - 2 * ts * (c + 4);
        const f12 = 2 * ss - 6 * ttc + 2 * ts * (c + 4);
        const f20 = 9 * w * (ttcc - ss) * c;
        const f21 = 3 * ss + 3 * ttcc + 6 * ts * c1;
        const f22 = 3 * ss + 3 * ttcc - 6 * ts * c1;
        const ch = Math.sqrt(c1 / 2);
        const invRo0 = 1.5 * ch * (ch + 1);
        const invRo02 = invRo0 * invRo0;
        const a0 = 2 * f20 + f10 * invRo0;
        const b0 = f20 - f00 * invRo02;
        const a1 = 2 * f21 + f11 * invRo0;
        const b1 = f21 - f01 * invRo02;
        const a2 = 2 * f22 + f12 * invRo0;
        const b2 = f22 - f02 * invRo02;
        const aa = a0 * a0 + a1 * a1 + a2 * a2;
        const ab = a0 * b0 + a1 * b1 + a2 * b2;
        const ro = ab / (aa * invRo0 + 1e-9);
        const e0 = f00 + ro * (f10 + ro * f20);
        const e1 = f01 + ro * (f11 + ro * f21);
        const e2 = f02 + ro * (f12 + ro * f22);
        if (!(e0 * e0 + e1 * e1 + e2 * e2 < this.errC))
            return 0;
        const r = ro * c1 - 1;
        const ro0 = t * r - ro * s;
        const ro1 = t * r + ro * s;
        const checkDir = checkFlags & FLAG_DIR_2 ? 2 : 1;
        if (dir & checkDir) {
            let testS = s;
            let test0 = ro0;
            let test1 = ro1;
            if (checkFlags & FLAG_DIR_2) {
                testS = -testS;
                test0 = -test0;
                test1 = -test1;
            }
            let flags = 0;
            if (2 * testS * r < dc0 + dc1)
                flags |= FLAG_INTERSECTION;
            if (n0Len - test0 < 0)
                flags |= FLAG_ZERO_0;
            if (n1Len + test1 < 0)
                flags |= FLAG_ZERO_1;
            if (n0Len + dc0 + testS - test1 * c < 0)
                flags |= FLAG_CLIP_0;
            if (n1Len + dc1 + testS + test0 * c < 0)
                flags |= FLAG_CLIP_1;
            if ((flags ^ checkFlags) & (checkFlags >> FLAG_COUNT)) {
                dir &= ~checkDir;
                if (!dir)
                    return 0;
            }
        }
        const d0c = 2 * dc0;
        const d0s = 2 * ds0;
        const d1c = 2 * dc1;
        const d1s = 2 * ds1;
        let dot0 = d0c + 3 * n0Len;
        let crs0 = d0s + 3 * ro0 * n0Len;
        let dot1 = d1c + 3 * n1Len;
        let crs1 = d1s + 3 * ro1 * n1Len;
        if (!(Math.abs(crs0) < this.errA * dot0 && Math.abs(crs1) < this.errA * dot1))
            return 0;
        const cl0 = c * n0Len;
        const sl0 = s * n0Len;
        const cl1 = c * n1Len;
        const sl1 = -s * n1Len;
        dot0 = d0c - ro0 * d0s + cl0 + ro1 * sl0 + cl1 / 3;
        dot1 = d1c - ro1 * d1s + cl1 + ro0 * sl1 + cl0 / 3;
        crs0 = d0s + ro0 * d0c - sl0 + ro1 * cl0 - sl1 / 3;
        crs1 = d1s + ro1 * d1c - sl1 + ro0 * cl1 - sl0 / 3;
        if (!(Math.abs(crs0) < this.errA * dot0 && Math.abs(crs1) < this.errA * dot1))
            return 0;
        this.estResult0X = n0x + n0y * ro0;
        this.estResult0Y = n0y - n0x * ro0;
        this.estResult1X = n1x + n1y * ro1;
        this.estResult1Y = n1y - n1x * ro1;
        return dir;
    }
    processCubic(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y, d0x, d0y, d1x, d1y, d2x, d2y, n0x, n0y, n0Len, n1x, n1y, n1Len, dir, first) {
        const c = n0x * n1x + n0y * n1y;
        const s = n0x * n1y - n0y * n1x;
        const dc0 = n0x * d1x + n0y * d1y;
        const dc1 = n1x * d1x + n1y * d1y;
        const ds0 = n0x * d1y - n0y * d1x;
        const ds1 = n1x * d1y - n1y * d1x;
        const f0 = n0Len * c + n1Len + dc1;
        const f1 = n1Len * c + n0Len + dc0;
        let g0 = n0Len * s - ds1;
        let g1 = n1Len * s + ds0;
        let absS = s;
        let checkDir = dir;
        let skipDir = 2;
        let flags = FLAG_INTERSECTION | FLAG_DIR_2;
        if (s < 0) {
            absS = -s;
            skipDir = 1;
            flags = 0;
            g0 = -g0;
            g1 = -g1;
        }
        if (!(dc0 + dc1 > 0)) {
            checkDir = 0;
        }
        else if (dir & skipDir) {
            if (f0 < absS && f1 < absS) {
                let d2 = (f0 + dc1) * n1Len + (f1 + dc0) * n0Len;
                d2 = (d2 + (d1x * d1x + d1y * d1y)) / 2;
                if (d2 < g0 && d2 < g1) {
                    let q = Math.sqrt(d2 / (2 - d2));
                    const h0 = (f0 * q + g0) * n1Len;
                    const h1 = (f1 * q + g1) * n0Len;
                    q *= (4.0 / 3) * d2;
                    if (h0 > q && h1 > q) {
                        if (!this.prepareSkip(p0x, p0y, skipDir, first))
                            return false;
                        if (f0 < 0 || f1 < 0) {
                            if (!this.emitPoint(p0x, p0y, 0, 0, OUTLINE_LINE_SEGMENT, skipDir) ||
                                !this.emitPoint(p3x, p3y, 0, 0, OUTLINE_LINE_SEGMENT, skipDir)) {
                                return false;
                            }
                        }
                        else {
                            const mul = f0 / absS;
                            if (!this.emitPoint(p0x, p0y, n0x * mul, n0y * mul, OUTLINE_LINE_SEGMENT, skipDir)) {
                                return false;
                            }
                        }
                        dir &= ~skipDir;
                        if (!dir) {
                            this.lastNormalX = n1x;
                            this.lastNormalY = n1y;
                            return true;
                        }
                    }
                }
                checkDir ^= skipDir;
            }
            else {
                if (ds0 < 0)
                    flags ^= MASK_INTERSECTION;
                if (ds1 < 0)
                    flags ^= MASK_INTERSECTION | FLAG_INTERSECTION;
                const parallel = (flags & MASK_INTERSECTION) !== 0;
                let badness = parallel ? 0 : 1;
                if (c + g0 < 1) {
                    if (parallel) {
                        flags ^= MASK_ZERO_0 | FLAG_ZERO_0;
                        if (c < 0)
                            flags ^= MASK_CLIP_0;
                        if (f0 > absS)
                            flags ^= FLAG_ZERO_0 | FLAG_CLIP_0;
                    }
                    badness++;
                }
                else {
                    flags ^= MASK_INTERSECTION | FLAG_INTERSECTION;
                    if (!parallel) {
                        flags ^= MASK_ZERO_0;
                        if (c > 0)
                            flags ^= MASK_CLIP_0;
                    }
                }
                if (c + g1 < 1) {
                    if (parallel) {
                        flags ^= MASK_ZERO_1 | FLAG_ZERO_1;
                        if (c < 0)
                            flags ^= MASK_CLIP_1;
                        if (f1 > absS)
                            flags ^= FLAG_ZERO_1 | FLAG_CLIP_1;
                    }
                    badness++;
                }
                else {
                    flags ^= MASK_INTERSECTION;
                    if (!parallel) {
                        flags ^= MASK_ZERO_1;
                        if (c > 0)
                            flags ^= MASK_CLIP_1;
                    }
                }
                if (badness > 2)
                    checkDir ^= skipDir;
            }
        }
        if (checkDir) {
            checkDir = this.estimateCubicError(c, s, dc0, dc1, ds0, ds1, n0x, n0y, n0Len, n1x, n1y, n1Len, flags, checkDir);
        }
        if (checkDir) {
            if (!this.emitFirstPoint(p0x, p0y, OUTLINE_CUBIC_SPLINE, checkDir))
                return false;
            if (!this.emitPoint(p1x, p1y, this.estResult0X, this.estResult0Y, 0, checkDir) ||
                !this.emitPoint(p2x, p2y, this.estResult1X, this.estResult1Y, 0, checkDir)) {
                return false;
            }
            dir &= ~checkDir;
            if (!dir) {
                this.lastNormalX = n1x;
                this.lastNormalY = n1y;
                return true;
            }
        }
        const q1xS = p0x + p1x;
        const q1yS = p0y + p1y;
        const cenX = p1x + p2x + 2;
        const cenY = p1y + p2y + 2;
        const q5xS = p2x + p3x;
        const q5yS = p2y + p3y;
        const q2xS = q1xS + cenX;
        const q2yS = q1yS + cenY;
        const q4xS = cenX + q5xS;
        const q4yS = cenY + q5yS;
        const n3x = (q2xS + q4xS - 1) >> 3;
        const n3y = (q2yS + q4yS - 1) >> 3;
        const q2x = q2xS >> 2;
        const q2y = q2yS >> 2;
        const q4x = q4xS >> 2;
        const q4y = q4yS >> 2;
        const q1x = q1xS >> 1;
        const q1y = q1yS >> 1;
        const q5x = q5xS >> 1;
        const q5y = q5yS >> 1;
        const nd0x = d0x / 2;
        const nd0y = d0y / 2;
        const cdx = d1x / 2;
        const cdy = d1y / 2;
        const nd4x = d2x / 2;
        const nd4y = d2y / 2;
        let nd1x = (nd0x + cdx) / 2;
        let nd1y = (nd0y + cdy) / 2;
        let nd3x = (cdx + nd4x) / 2;
        let nd3y = (cdy + nd4y) / 2;
        const nd2x = (nd1x + nd3x) / 2;
        const nd2y = (nd1y + nd3y) / 2;
        const len = Math.sqrt(nd2x * nd2x + nd2y * nd2y);
        if (len < this.minLen) {
            nd1x += nd2x;
            nd1y += nd2y;
            nd3x += nd2x;
            nd3y += nd2y;
            const len1 = Math.sqrt(nd1x * nd1x + nd1y * nd1y);
            let m1x;
            let m1y;
            let m1l;
            if (len1 < this.minLen) {
                m1x = n0x;
                m1y = n0y;
                m1l = n0Len;
            }
            else {
                const s1 = 1 / len1;
                m1x = nd1x * s1;
                m1y = nd1y * s1;
                m1l = len1;
            }
            const len2 = Math.sqrt(nd3x * nd3x + nd3y * nd3y);
            let m2x;
            let m2y;
            let m2l;
            if (len2 < this.minLen) {
                m2x = n1x;
                m2y = n1y;
                m2l = n1Len;
            }
            else {
                const s2 = 1 / len2;
                m2x = nd3x * s2;
                m2y = nd3y * s2;
                m2l = len2;
            }
            if (len1 < this.minLen) {
                if (!this.emitFirstPoint(p0x, p0y, OUTLINE_LINE_SEGMENT, dir))
                    return false;
            }
            else {
                if (!this.processCubic(p0x, p0y, q1x, q1y, q2x, q2y, n3x, n3y, nd0x, nd0y, nd1x, nd1y, 0, 0, n0x, n0y, n0Len / 2, m1x, m1y, m1l, dir, first)) {
                    return false;
                }
            }
            if (!this.startSegment(q2x, q2y, m2x, m2y, dir))
                return false;
            if (len2 < this.minLen) {
                if (!this.emitFirstPoint(n3x, n3y, OUTLINE_LINE_SEGMENT, dir))
                    return false;
            }
            else {
                if (!this.processCubic(n3x, n3y, q4x, q4y, q5x, q5y, p3x, p3y, 0, 0, nd3x, nd3y, nd4x, nd4y, m2x, m2y, m2l, n1x, n1y, n1Len / 2, dir, false)) {
                    return false;
                }
            }
            return true;
        }
        const scale = 1 / len;
        const mx = nd2x * scale;
        const my = nd2y * scale;
        return (this.processCubic(p0x, p0y, q1x, q1y, q2x, q2y, n3x, n3y, nd0x, nd0y, nd1x, nd1y, nd2x, nd2y, n0x, n0y, n0Len / 2, mx, my, len, dir, first) &&
            this.processCubic(n3x, n3y, q4x, q4y, q5x, q5y, p3x, p3y, nd2x, nd2y, nd3x, nd3y, nd4x, nd4y, mx, my, len, n1x, n1y, n1Len / 2, dir, false));
    }
    addCubic(p1x, p1y, p2x, p2y, p3x, p3y, dir) {
        const p0x = this.lastPointX;
        const p0y = this.lastPointY;
        let flags = 9;
        let dx0 = p1x - p0x;
        let dy0 = p1y - p0y;
        if (dx0 > -this.eps && dx0 < this.eps && dy0 > -this.eps && dy0 < this.eps) {
            dx0 = p2x - p0x;
            dy0 = p2y - p0y;
            if (dx0 > -this.eps && dx0 < this.eps && dy0 > -this.eps && dy0 < this.eps) {
                return this.addLine(p3x, p3y, dir);
            }
            flags ^= 1;
        }
        let dx2 = p3x - p2x;
        let dy2 = p3y - p2y;
        if (dx2 > -this.eps && dx2 < this.eps && dy2 > -this.eps && dy2 < this.eps) {
            dx2 = p3x - p1x;
            dy2 = p3y - p1y;
            if (dx2 > -this.eps && dx2 < this.eps && dy2 > -this.eps && dy2 < this.eps) {
                return this.addLine(p3x, p3y, dir);
            }
            flags ^= 4;
        }
        if (flags === 12)
            return this.addLine(p3x, p3y, dir);
        this.lastPointX = p3x;
        this.lastPointY = p3y;
        const i0 = flags & 3;
        const i1 = flags >> 2;
        const sx = i0 === 0 ? p0x : i0 === 1 ? p1x : p2x;
        const sy = i0 === 0 ? p0y : i0 === 1 ? p1y : p2y;
        const ex = i1 === 2 ? p2x : p3x;
        const ey = i1 === 2 ? p2y : p3y;
        const dx1 = ex - sx;
        const dy1 = ey - sy;
        const d0x = dy0 * this.yscale;
        const d0y = -dx0 * this.xscale;
        const d1x = dy1 * this.yscale;
        const d1y = -dx1 * this.xscale;
        const d2x = dy2 * this.yscale;
        const d2y = -dx2 * this.xscale;
        const len0 = Math.sqrt(d0x * d0x + d0y * d0y);
        const len2 = Math.sqrt(d2x * d2x + d2y * d2y);
        const scale0 = 1 / len0;
        const scale2 = 1 / len2;
        const n0x = d0x * scale0;
        const n0y = d0y * scale0;
        const n1x = d2x * scale2;
        const n1y = d2y * scale2;
        const first = this.contourStart;
        return (this.startSegment(p0x, p0y, n0x, n0y, dir) &&
            this.processCubic(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y, d0x, d0y, d1x, d1y, d2x, d2y, n0x, n0y, len0, n1x, n1y, len2, dir, first));
    }
    closeContour(dir) {
        if (this.contourStart) {
            if ((dir & 3) === 3)
                dir = 1;
            if (!this.drawCircle(this.lastPointX, this.lastPointY, dir))
                return false;
        }
        else {
            if (!this.addLine(this.firstPointX, this.firstPointY, dir))
                return false;
            if (!this.startSegment(this.firstPointX, this.firstPointY, this.firstNormalX, this.firstNormalY, dir)) {
                return false;
            }
            if (!this.emitPoint(this.firstPointX, this.firstPointY, this.firstNormalX, this.firstNormalY, OUTLINE_LINE_SEGMENT, ~this.lastSkip & dir & this.firstSkip)) {
                return false;
            }
            if (this.lastNormalX !== this.firstNormalX || this.lastNormalY !== this.firstNormalY) {
                this.fixFirstPoint(this.firstPointX, this.firstPointY, this.lastNormalX, this.lastNormalY, ~this.lastSkip & dir & ~this.firstSkip);
            }
            this.contourStart = true;
        }
        if (dir & 1) {
            const idx = this.result0.nSegments - 1;
            this.result0.segments[idx] = this.result0.segments[idx] | OUTLINE_CONTOUR_END;
        }
        if (dir & 2) {
            const idx = this.result1.nSegments - 1;
            this.result1.segments[idx] = this.result1.segments[idx] | OUTLINE_CONTOUR_END;
        }
        this.contourFirst0 = this.result0.nPoints;
        this.contourFirst1 = this.result1.nPoints;
        return true;
    }
}
