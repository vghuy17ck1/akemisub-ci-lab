import { AssOutline, OUTLINE_CONTOUR_END, OUTLINE_COUNT_MASK, } from '../geometry/outline.js';
import { transformOutline2d, transformOutline3d } from '../geometry/transform.js';
import { LINES_BAD, LINES_LIMIT, LINES_OK } from '../kernels/kernel-types.js';
import { lineScale } from './fixed64.js';
import { LineSet, PackedLineSet } from './line-set.js';
import { SEG_A, SEG_B, SEG_DN, SEG_EXACT_BOTTOM, SEG_EXACT_LEFT, SEG_EXACT_RIGHT, SEG_EXACT_TOP, SEG_FLAGS, SEG_INTS, SEG_SCALE, SEG_UL_DR, SEG_XMAX, SEG_XMIN, SEG_YMAX, SEG_YMIN, SegmentBuffer, } from './segment-buffer.js';
import { TileKernels } from './tile-kernels.js';
const FLAG_SOLID = 1;
const FLAG_COMPLEX = 2;
const FLAG_REVERSE = 4;
const FLAG_GENERIC = 8;
const SEGMENT_INTS = 10; // struct segment of a PackedLineSet
const TWO_POW_32 = 4294967296;
const KERNEL_OUTLINE_ERROR = 16; // the value wasm_ass_set_outline is built for
/**
 * Port of ass_rasterizer.c. Segment arithmetic stays exact while outline coordinates stay below
 * about 2^21 in 1/64 px, so glyphs up to about 32768 px.
 */
export class Rasterizer {
    bbox = { xMin: 0, yMin: 0, xMax: 0, yMax: 0 };
    tileOrder;
    outlineError;
    kernels;
    // WebAssembly scan conversion, which `fill` tries first
    wasm;
    // the same kernel when it makes lines
    lineKernel;
    kernelOutlines;
    // the current lines are in the kernel, not in lines0
    inKernel = false;
    // where the kernel lines came from, to make them again in TypeScript when the kernel cannot fill
    path0 = null;
    path1 = null;
    restored = null;
    // the outlines `shape` made the kernel lines from, and the matrix, for the same purpose
    shapeSrc0 = null;
    shapeSrc1 = null;
    shapePersp = false;
    shapeMatrix = new Float64Array(9);
    remade0 = new AssOutline();
    remade1 = new AssOutline();
    lines0 = new SegmentBuffer();
    lines1 = new SegmentBuffer();
    size0 = 0;
    size1 = 0;
    nFirst = 0;
    // Output of the split functions, read by the caller right after each call.
    winding0 = 0;
    winding1 = 0;
    out00 = 0;
    out01 = 0;
    out10 = 0;
    out11 = 0;
    // the size of the part `fillWindow` makes
    windowW = 0;
    windowH = 0;
    /** tileOrder 4 is 16 px tiles, 5 is 32 px tiles (ASS_FLAG_LARGE_TILES). */
    constructor(tileOrder = 4, outlineError = 16, wasm = null) {
        this.wasm = wasm;
        this.lineKernel = wasm?.lines ? wasm : null;
        this.kernelOutlines = this.lineKernel !== null && outlineError === KERNEL_OUTLINE_ERROR;
        this.tileOrder = tileOrder;
        this.outlineError = outlineError;
        this.kernels = new TileKernels(tileOrder);
    }
    get tileMask() {
        return (1 << this.tileOrder) - 1;
    }
    // ass_rasterizer_set_outline
    /** @frameLoop */
    setOutline(path, extra) {
        const kernel = this.lineKernel;
        if (kernel && this.kernelOutlines) {
            if (!extra) {
                this.inKernel = false;
                this.restored = null;
                this.shapeSrc0 = null;
            }
            if (!extra || this.inKernel) {
                const status = kernel.setOutline(path, extra, this.outlineError);
                if (status === LINES_OK) {
                    if (extra)
                        this.path1 = path;
                    else {
                        this.path0 = path;
                        this.path1 = null;
                    }
                    this.inKernel = true;
                    kernel.readBox(this.bbox);
                    return true;
                }
                if (status === LINES_BAD) {
                    this.inKernel = false;
                    return false;
                }
                // LINES_LIMIT: the kernel cannot take this bitmap, so TypeScript makes all of its lines
                if (extra) {
                    this.inKernel = false;
                    this.setOutlineTs(this.path0, false);
                }
            }
        }
        return this.setOutlineTs(path, extra);
    }
    /**
     * Transforms two cached outlines with `m` and makes their lines in the kernel in one call, which
     * is `setOutline` on both transformed outlines. LINES_LIMIT when the kernel cannot do it, and the
     * caller then transforms in TypeScript.
     * @frameLoop
     */
    shape(src0, src1, m, persp) {
        this.inKernel = false;
        this.restored = null;
        const kernel = this.lineKernel;
        if (!kernel || !this.kernelOutlines)
            return LINES_LIMIT;
        const status = kernel.shape(src0, src1, m, persp, this.outlineError);
        if (status !== LINES_OK)
            return status;
        this.inKernel = true;
        this.path0 = null;
        this.path1 = null;
        this.shapeSrc0 = src0;
        this.shapeSrc1 = src1;
        this.shapePersp = persp;
        this.shapeMatrix.set(m);
        kernel.readBox(this.bbox);
        return LINES_OK;
    }
    // The lines of the last `shape` or `setOutline` pair, made again in TypeScript.
    /** @frameLoop */
    remakeLines() {
        const src0 = this.shapeSrc0;
        if (src0) {
            const out0 = this.remade0;
            const out1 = this.remade1;
            const src1 = this.shapeSrc1;
            if (this.shapePersp) {
                transformOutline3d(out0, src0, this.shapeMatrix);
                transformOutline3d(out1, src1, this.shapeMatrix);
            }
            else {
                transformOutline2d(out0, src0, this.shapeMatrix);
                transformOutline2d(out1, src1, this.shapeMatrix);
            }
            this.setOutlineTs(out0, false);
            this.setOutlineTs(out1, true);
            return;
        }
        this.setOutlineTs(this.path0, false);
        if (this.path1)
            this.setOutlineTs(this.path1, true);
    }
    /** @frameLoop */
    setOutlineTs(path, extra) {
        if (!extra) {
            this.bbox.xMin = 0x7fffffff;
            this.bbox.yMin = 0x7fffffff;
            this.bbox.xMax = -0x80000000;
            this.bbox.yMax = -0x80000000;
            this.nFirst = 0;
        }
        this.size0 = this.nFirst;
        const px = path.pointsX;
        const py = path.pointsY;
        let start = 0;
        let cur = 0;
        for (let i = 0; i < path.nSegments; i++) {
            const seg = path.segments[i];
            const n = seg & OUTLINE_COUNT_MASK;
            cur += n;
            let end = cur;
            if (seg & OUTLINE_CONTOUR_END) {
                end = start;
                start = cur;
            }
            if (n === 1) {
                this.addLine(px[cur - 1], py[cur - 1], px[end], py[end]);
            }
            else if (n === 2) {
                this.addQuadratic(px[cur - 2], py[cur - 2], px[cur - 1], py[cur - 1], px[end], py[end]);
            }
            else if (n === 3) {
                this.addCubic(px[cur - 3], py[cur - 3], px[cur - 2], py[cur - 2], px[cur - 1], py[cur - 1], px[end], py[end]);
            }
            else {
                return false;
            }
        }
        const lines = this.lines0;
        const bbox = this.bbox;
        for (let k = this.nFirst; k < this.size0; k++) {
            if (lines.v[k * SEG_INTS + SEG_XMIN] < bbox.xMin)
                bbox.xMin = lines.v[k * SEG_INTS + SEG_XMIN];
            if (lines.v[k * SEG_INTS + SEG_YMIN] < bbox.yMin)
                bbox.yMin = lines.v[k * SEG_INTS + SEG_YMIN];
            if (lines.v[k * SEG_INTS + SEG_XMAX] > bbox.xMax)
                bbox.xMax = lines.v[k * SEG_INTS + SEG_XMAX];
            if (lines.v[k * SEG_INTS + SEG_YMAX] > bbox.yMax)
                bbox.yMax = lines.v[k * SEG_INTS + SEG_YMAX];
        }
        if (!extra)
            this.nFirst = this.size0;
        return true;
    }
    /** Lines of the last `setOutline` pair. */
    get lineCount() {
        return this.inKernel && this.lineKernel ? this.lineKernel.count : this.size0;
    }
    /** Copies the lines of the last `setOutline` pair, so `fill` can run later or elsewhere. */
    captureLines() {
        const kernel = this.lineKernel;
        if (this.inKernel && kernel) {
            const b = this.bbox;
            return new PackedLineSet(kernel.count, kernel.first, [b.xMin, b.yMin, b.xMax, b.yMax], kernel.capture());
        }
        const n = this.size0;
        const l = this.lines0;
        const b = this.bbox;
        return new LineSet(n, this.nFirst, [b.xMin, b.yMin, b.xMax, b.yMax], l.c.slice(0, n), l.v.slice(0, n * SEG_INTS));
    }
    /** Loads lines made by `captureLines`, as if `setOutline` had just made them. @frameLoop */
    restoreLines(set) {
        this.inKernel = false;
        this.restored = null;
        if (set.kind === 'packed') {
            this.bbox.xMin = set.bboxXMin;
            this.bbox.yMin = set.bboxYMin;
            this.bbox.xMax = set.bboxXMax;
            this.bbox.yMax = set.bboxYMax;
            if (this.lineKernel?.restore(set.buffer, set.count, set.first, this.bbox)) {
                this.inKernel = true;
                this.restored = set;
            }
            else {
                this.unpack(set);
            }
            return;
        }
        const l = this.lines0;
        l.ensure(set.count);
        l.c.set(set.c);
        l.v.set(set.v);
        this.size0 = set.count;
        this.size1 = 0;
        this.nFirst = set.first;
        this.bbox.xMin = set.bboxXMin;
        this.bbox.yMin = set.bboxYMin;
        this.bbox.xMax = set.bboxXMax;
        this.bbox.yMax = set.bboxYMax;
    }
    /** Reads the lines of a PackedLineSet into lines0, with the same values the kernel holds. @frameLoop */
    unpack(set) {
        const l = this.lines0;
        l.ensure(set.count);
        // frame-loop-ignore: a view of the received lines
        const ints = new Int32Array(set.buffer, 0, set.count * SEGMENT_INTS);
        for (let k = 0, o = 0; k < set.count; k++, o += SEGMENT_INTS) {
            l.c[k] = ints[o + 1] * TWO_POW_32 + (ints[o] >>> 0);
            l.v[k * SEG_INTS + SEG_A] = ints[o + 2];
            l.v[k * SEG_INTS + SEG_B] = ints[o + 3];
            l.v[k * SEG_INTS + SEG_SCALE] = ints[o + 4];
            l.v[k * SEG_INTS + SEG_FLAGS] = ints[o + 5];
            l.v[k * SEG_INTS + SEG_XMIN] = ints[o + 6];
            l.v[k * SEG_INTS + SEG_XMAX] = ints[o + 7];
            l.v[k * SEG_INTS + SEG_YMIN] = ints[o + 8];
            l.v[k * SEG_INTS + SEG_YMAX] = ints[o + 9];
        }
        this.size0 = set.count;
        this.size1 = 0;
        this.nFirst = set.first;
        this.bbox.xMin = set.bboxXMin;
        this.bbox.yMin = set.bboxYMin;
        this.bbox.xMax = set.bboxXMax;
        this.bbox.yMax = set.bboxYMax;
    }
    // ass_rasterizer_fill. buf is rewritten completely, width and height are whole tiles.
    /** @frameLoop */
    fill(buf, x0, y0, width, height, stride) {
        if (this.inKernel) {
            this.inKernel = false;
            if (this.lineKernel.fillLines(buf, x0, y0, width, height, stride)) {
                this.restored = null;
                this.size0 = 0;
                this.size1 = 0;
                return;
            }
            // the kernel lines are spoiled: make them again here
            if (this.restored) {
                this.unpack(this.restored);
                this.restored = null;
            }
            else {
                this.remakeLines();
            }
        }
        if (this.wasm?.fill(buf, x0, y0, width, height, stride, this.lines0, this.size0, this.nFirst, this.bbox)) {
            this.size0 = 0;
            this.size1 = 0;
            return;
        }
        this.place(x0, y0, width, height);
        this.fillLevel(buf, 0, width, height, stride, 0, this.out00, this.out01, this.winding0, this.winding1);
    }
    /**
     * Makes one part of the bitmap `fill` would make, with the same bytes. left, top, w and h are
     * whole tiles in that bitmap, buf gets only this part.
     * @frameLoop
     */
    fillWindow(buf, x0, y0, width, height, stride, left, top, w, h) {
        if (this.inKernel) {
            this.inKernel = false;
            this.remakeLines();
        }
        this.windowW = w;
        this.windowH = h;
        this.place(x0, y0, width, height);
        this.fillWindowLevel(buf, -left, -top, width, height, stride, 0, this.out00, this.out01, this.winding0, this.winding1);
    }
    // The first half of ass_rasterizer_fill. The line counts are left in out00 and out01.
    /** @frameLoop */
    place(x0, y0, width, height) {
        x0 *= 64;
        y0 *= 64;
        const lines = this.lines0;
        for (let i = 0; i < this.size0; i++) {
            lines.v[i * SEG_INTS + SEG_XMIN] = lines.v[i * SEG_INTS + SEG_XMIN] - x0;
            lines.v[i * SEG_INTS + SEG_XMAX] = lines.v[i * SEG_INTS + SEG_XMAX] - x0;
            lines.v[i * SEG_INTS + SEG_YMIN] = lines.v[i * SEG_INTS + SEG_YMIN] - y0;
            lines.v[i * SEG_INTS + SEG_YMAX] = lines.v[i * SEG_INTS + SEG_YMAX] - y0;
            lines.c[i] =
                lines.c[i] - (lines.v[i * SEG_INTS + SEG_A] * x0 + lines.v[i * SEG_INTS + SEG_B] * y0);
        }
        const bbox = this.bbox;
        bbox.xMin -= x0;
        bbox.xMax -= x0;
        bbox.yMin -= y0;
        bbox.yMax -= y0;
        this.lines1.ensure(this.size0 + this.size1);
        let n0 = this.nFirst;
        let n1 = this.size0 - this.nFirst;
        this.winding0 = 0;
        this.winding1 = 0;
        const sizeX = width * 64;
        const sizeY = height * 64;
        if (bbox.xMax >= sizeX) {
            this.splitHorz(lines, 0, n0, n1, lines, 0, this.lines1, 0, sizeX);
            n0 = this.out00;
            n1 = this.out01;
            this.winding0 = 0;
            this.winding1 = 0;
        }
        if (bbox.yMax >= sizeY) {
            this.splitVert(lines, 0, n0, n1, lines, 0, this.lines1, 0, sizeY);
            n0 = this.out00;
            n1 = this.out01;
            this.winding0 = 0;
            this.winding1 = 0;
        }
        if (bbox.xMin <= 0) {
            this.splitHorz(lines, 0, n0, n1, this.lines1, 0, lines, 0, 0);
            n0 = this.out10;
            n1 = this.out11;
        }
        if (bbox.yMin <= 0) {
            this.splitVert(lines, 0, n0, n1, this.lines1, 0, lines, 0, 0);
            n0 = this.out10;
            n1 = this.out11;
        }
        this.size0 = n0 + n1;
        this.size1 = 0;
        this.out00 = n0;
        this.out01 = n1;
    }
    /** @frameLoop */
    addLine(x0, y0, x1, y1) {
        const x = x1 - x0;
        const y = y1 - y0;
        if (!x && !y)
            return;
        const lines = this.lines0;
        lines.ensure(this.size0 + 1);
        const k = this.size0++;
        let flags = SEG_EXACT_LEFT | SEG_EXACT_RIGHT | SEG_EXACT_TOP | SEG_EXACT_BOTTOM;
        if (x < 0)
            flags ^= SEG_UL_DR;
        if (y >= 0)
            flags ^= SEG_DN | SEG_UL_DR;
        lines.v[k * SEG_INTS + SEG_FLAGS] = flags;
        lines.v[k * SEG_INTS + SEG_XMIN] = x0 < x1 ? x0 : x1;
        lines.v[k * SEG_INTS + SEG_XMAX] = x0 > x1 ? x0 : x1;
        lines.v[k * SEG_INTS + SEG_YMIN] = y0 < y1 ? y0 : y1;
        lines.v[k * SEG_INTS + SEG_YMAX] = y0 > y1 ? y0 : y1;
        // halfplane normalization
        const absX = x < 0 ? -x : x;
        const absY = y < 0 ? -y : y;
        const maxAb = absX > absY ? absX : absY;
        const shift = 30 - (31 - Math.clz32(maxAb));
        const factor = shift >= 0 ? 1 << shift : 2 ** shift;
        lines.v[k * SEG_INTS + SEG_A] = y * factor;
        lines.v[k * SEG_INTS + SEG_B] = -x * factor;
        lines.c[k] = (y * x0 - x * y0) * factor;
        lines.v[k * SEG_INTS + SEG_SCALE] = lineScale(shift >= 0 ? (maxAb << (shift + 1)) >>> 0 : (maxAb * 2 ** (shift + 1)) >>> 0);
    }
    /** @frameLoop */
    subdivide(begX, begY, endX, endY, ptX, ptY) {
        const rx = endX - begX;
        const ry = endY - begY;
        const r2 = rx * rx + ry * ry;
        const absX = rx < 0 ? -rx : rx;
        const absY = ry < 0 ? -ry : ry;
        const er = this.outlineError * (absX > absY ? absX : absY);
        const x = ptX - begX;
        const y = ptY - begY;
        const pdr = rx * x + ry * y;
        const pcr = rx * y - ry * x;
        return pdr < -er || pdr > r2 + er || (pcr < 0 ? -pcr : pcr) > er;
    }
    /** @frameLoop */
    addQuadratic(x0, y0, x1, y1, x2, y2) {
        if (!this.subdivide(x0, y0, x2, y2, x1, y1)) {
            this.addLine(x0, y0, x2, y2);
            return;
        }
        const n1x = (x0 + x1) | 0;
        const n1y = (y0 + y1) | 0;
        const n3x = (x1 + x2) | 0;
        const n3y = (y1 + y2) | 0;
        const n2x = (n1x + n3x + 2) >> 2;
        const n2y = (n1y + n3y + 2) >> 2;
        this.addQuadratic(x0, y0, n1x >> 1, n1y >> 1, n2x, n2y);
        this.addQuadratic(n2x, n2y, n3x >> 1, n3y >> 1, x2, y2);
    }
    /** @frameLoop */
    addCubic(x0, y0, x1, y1, x2, y2, x3, y3) {
        if (!this.subdivide(x0, y0, x3, y3, x1, y1) && !this.subdivide(x0, y0, x3, y3, x2, y2)) {
            this.addLine(x0, y0, x3, y3);
            return;
        }
        const n1x = (x0 + x1) | 0;
        const n1y = (y0 + y1) | 0;
        const cx = (x1 + x2 + 2) | 0;
        const cy = (y1 + y2 + 2) | 0;
        const n5x = (x2 + x3) | 0;
        const n5y = (y2 + y3) | 0;
        const n2x = (n1x + cx) | 0;
        const n2y = (n1y + cy) | 0;
        const n4x = (cx + n5x) | 0;
        const n4y = (cy + n5y) | 0;
        const n3x = (n2x + n4x - 1) >> 3;
        const n3y = (n2y + n4y - 1) >> 3;
        this.addCubic(x0, y0, n1x >> 1, n1y >> 1, n2x >> 2, n2y >> 2, n3x, n3y);
        this.addCubic(n3x, n3y, n4x >> 2, n4y >> 2, n5x >> 1, n5y >> 1, x3, y3);
    }
    /** @frameLoop */
    moveX(lines, k, x) {
        lines.v[k * SEG_INTS + SEG_XMIN] = lines.v[k * SEG_INTS + SEG_XMIN] - x;
        lines.v[k * SEG_INTS + SEG_XMAX] = lines.v[k * SEG_INTS + SEG_XMAX] - x;
        if (lines.v[k * SEG_INTS + SEG_XMIN] < 0)
            lines.v[k * SEG_INTS + SEG_XMIN] = 0;
        lines.c[k] = lines.c[k] - lines.v[k * SEG_INTS + SEG_A] * x;
        const flags = lines.v[k * SEG_INTS + SEG_FLAGS];
        if (!lines.v[k * SEG_INTS + SEG_XMIN] &&
            (flags & (SEG_EXACT_LEFT | SEG_UL_DR)) === (SEG_EXACT_LEFT | SEG_UL_DR)) {
            lines.v[k * SEG_INTS + SEG_FLAGS] = flags & ~SEG_EXACT_TOP;
        }
    }
    /** @frameLoop */
    moveY(lines, k, y) {
        lines.v[k * SEG_INTS + SEG_YMIN] = lines.v[k * SEG_INTS + SEG_YMIN] - y;
        lines.v[k * SEG_INTS + SEG_YMAX] = lines.v[k * SEG_INTS + SEG_YMAX] - y;
        if (lines.v[k * SEG_INTS + SEG_YMIN] < 0)
            lines.v[k * SEG_INTS + SEG_YMIN] = 0;
        lines.c[k] = lines.c[k] - lines.v[k * SEG_INTS + SEG_B] * y;
        const flags = lines.v[k * SEG_INTS + SEG_FLAGS];
        if (!lines.v[k * SEG_INTS + SEG_YMIN] &&
            (flags & (SEG_EXACT_TOP | SEG_UL_DR)) === (SEG_EXACT_TOP | SEG_UL_DR)) {
            lines.v[k * SEG_INTS + SEG_FLAGS] = flags & ~SEG_EXACT_LEFT;
        }
    }
    // segment_split_horz: line is cut at x, its right part goes to next.
    /** @frameLoop */
    splitSegHorz(lines, k, next, nk, x) {
        next.copyFrom(nk, lines, k);
        next.c[nk] = next.c[nk] - lines.v[k * SEG_INTS + SEG_A] * x;
        next.v[nk * SEG_INTS + SEG_XMIN] = 0;
        next.v[nk * SEG_INTS + SEG_XMAX] = next.v[nk * SEG_INTS + SEG_XMAX] - x;
        lines.v[k * SEG_INTS + SEG_XMAX] = x;
        let lineFlags = lines.v[k * SEG_INTS + SEG_FLAGS] & ~SEG_EXACT_TOP;
        let nextFlags = next.v[nk * SEG_INTS + SEG_FLAGS] & ~SEG_EXACT_BOTTOM;
        if (lineFlags & SEG_UL_DR) {
            const tmp = lineFlags;
            lineFlags = nextFlags;
            nextFlags = tmp;
        }
        lines.v[k * SEG_INTS + SEG_FLAGS] = lineFlags | SEG_EXACT_RIGHT;
        next.v[nk * SEG_INTS + SEG_FLAGS] = nextFlags | SEG_EXACT_LEFT;
    }
    // segment_split_vert
    /** @frameLoop */
    splitSegVert(lines, k, next, nk, y) {
        next.copyFrom(nk, lines, k);
        next.c[nk] = next.c[nk] - lines.v[k * SEG_INTS + SEG_B] * y;
        next.v[nk * SEG_INTS + SEG_YMIN] = 0;
        next.v[nk * SEG_INTS + SEG_YMAX] = next.v[nk * SEG_INTS + SEG_YMAX] - y;
        lines.v[k * SEG_INTS + SEG_YMAX] = y;
        let lineFlags = lines.v[k * SEG_INTS + SEG_FLAGS] & ~SEG_EXACT_LEFT;
        let nextFlags = next.v[nk * SEG_INTS + SEG_FLAGS] & ~SEG_EXACT_RIGHT;
        if (lineFlags & SEG_UL_DR) {
            const tmp = lineFlags;
            lineFlags = nextFlags;
            nextFlags = tmp;
        }
        lines.v[k * SEG_INTS + SEG_FLAGS] = lineFlags | SEG_EXACT_BOTTOM;
        next.v[nk * SEG_INTS + SEG_FLAGS] = nextFlags | SEG_EXACT_TOP;
    }
    /** @frameLoop */
    checkLeft(l, k, x) {
        const flags = l.v[k * SEG_INTS + SEG_FLAGS];
        if (flags & SEG_EXACT_LEFT)
            return l.v[k * SEG_INTS + SEG_XMIN] >= x;
        let cc = l.c[k] -
            l.v[k * SEG_INTS + SEG_A] * x -
            l.v[k * SEG_INTS + SEG_B] *
                (flags & SEG_UL_DR ? l.v[k * SEG_INTS + SEG_YMIN] : l.v[k * SEG_INTS + SEG_YMAX]);
        if (l.v[k * SEG_INTS + SEG_A] < 0)
            cc = -cc;
        return cc >= 0;
    }
    /** @frameLoop */
    checkRight(l, k, x) {
        const flags = l.v[k * SEG_INTS + SEG_FLAGS];
        if (flags & SEG_EXACT_RIGHT)
            return l.v[k * SEG_INTS + SEG_XMAX] <= x;
        let cc = l.c[k] -
            l.v[k * SEG_INTS + SEG_A] * x -
            l.v[k * SEG_INTS + SEG_B] *
                (flags & SEG_UL_DR ? l.v[k * SEG_INTS + SEG_YMAX] : l.v[k * SEG_INTS + SEG_YMIN]);
        if (l.v[k * SEG_INTS + SEG_A] > 0)
            cc = -cc;
        return cc >= 0;
    }
    /** @frameLoop */
    checkTop(l, k, y) {
        const flags = l.v[k * SEG_INTS + SEG_FLAGS];
        if (flags & SEG_EXACT_TOP)
            return l.v[k * SEG_INTS + SEG_YMIN] >= y;
        let cc = l.c[k] -
            l.v[k * SEG_INTS + SEG_B] * y -
            l.v[k * SEG_INTS + SEG_A] *
                (flags & SEG_UL_DR ? l.v[k * SEG_INTS + SEG_XMIN] : l.v[k * SEG_INTS + SEG_XMAX]);
        if (l.v[k * SEG_INTS + SEG_B] < 0)
            cc = -cc;
        return cc >= 0;
    }
    /** @frameLoop */
    checkBottom(l, k, y) {
        const flags = l.v[k * SEG_INTS + SEG_FLAGS];
        if (flags & SEG_EXACT_BOTTOM)
            return l.v[k * SEG_INTS + SEG_YMAX] <= y;
        let cc = l.c[k] -
            l.v[k * SEG_INTS + SEG_B] * y -
            l.v[k * SEG_INTS + SEG_A] *
                (flags & SEG_UL_DR ? l.v[k * SEG_INTS + SEG_XMAX] : l.v[k * SEG_INTS + SEG_XMIN]);
        if (l.v[k * SEG_INTS + SEG_B] > 0)
            cc = -cc;
        return cc >= 0;
    }
    // polyline_split_horz. src and dst0 may be the same buffer when the dst index does not pass src.
    // Reads and updates winding0/1, writes out00..out11.
    /** @frameLoop */
    splitHorz(src, srcOff, nSrc0, nSrc1, dst0, dst0Off, dst1, dst1Off, x) {
        const cmp = srcOff + nSrc0;
        const end = cmp + nSrc1;
        let o00 = 0;
        let o01 = 0;
        let o10 = 0;
        let o11 = 0;
        for (let i = srcOff; i < end; i++) {
            const second = i >= cmp;
            let delta = 0;
            if (!src.v[i * SEG_INTS + SEG_YMIN] && src.v[i * SEG_INTS + SEG_FLAGS] & SEG_EXACT_TOP)
                delta = src.v[i * SEG_INTS + SEG_A] < 0 ? 1 : -1;
            if (this.checkRight(src, i, x)) {
                if (second)
                    this.winding1 += delta;
                else
                    this.winding0 += delta;
                if (src.v[i * SEG_INTS + SEG_XMIN] >= x)
                    continue;
                dst0.copyFrom(dst0Off, src, i);
                if (dst0.v[dst0Off * SEG_INTS + SEG_XMAX] > x)
                    dst0.v[dst0Off * SEG_INTS + SEG_XMAX] = x;
                dst0Off++;
                if (second)
                    o01++;
                else
                    o00++;
                continue;
            }
            if (this.checkLeft(src, i, x)) {
                dst1.copyFrom(dst1Off, src, i);
                this.moveX(dst1, dst1Off, x);
                dst1Off++;
                if (second)
                    o11++;
                else
                    o10++;
                continue;
            }
            if (src.v[i * SEG_INTS + SEG_FLAGS] & SEG_UL_DR) {
                if (second)
                    this.winding1 += delta;
                else
                    this.winding0 += delta;
            }
            dst0.copyFrom(dst0Off, src, i);
            this.splitSegHorz(dst0, dst0Off, dst1, dst1Off, x);
            dst0Off++;
            dst1Off++;
            if (second) {
                o01++;
                o11++;
            }
            else {
                o00++;
                o10++;
            }
        }
        this.out00 = o00;
        this.out01 = o01;
        this.out10 = o10;
        this.out11 = o11;
    }
    // polyline_split_vert
    /** @frameLoop */
    splitVert(src, srcOff, nSrc0, nSrc1, dst0, dst0Off, dst1, dst1Off, y) {
        const cmp = srcOff + nSrc0;
        const end = cmp + nSrc1;
        let o00 = 0;
        let o01 = 0;
        let o10 = 0;
        let o11 = 0;
        for (let i = srcOff; i < end; i++) {
            const second = i >= cmp;
            let delta = 0;
            if (!src.v[i * SEG_INTS + SEG_XMIN] && src.v[i * SEG_INTS + SEG_FLAGS] & SEG_EXACT_LEFT)
                delta = src.v[i * SEG_INTS + SEG_B] < 0 ? 1 : -1;
            if (this.checkBottom(src, i, y)) {
                if (second)
                    this.winding1 += delta;
                else
                    this.winding0 += delta;
                if (src.v[i * SEG_INTS + SEG_YMIN] >= y)
                    continue;
                dst0.copyFrom(dst0Off, src, i);
                if (dst0.v[dst0Off * SEG_INTS + SEG_YMAX] > y)
                    dst0.v[dst0Off * SEG_INTS + SEG_YMAX] = y;
                dst0Off++;
                if (second)
                    o01++;
                else
                    o00++;
                continue;
            }
            if (this.checkTop(src, i, y)) {
                dst1.copyFrom(dst1Off, src, i);
                this.moveY(dst1, dst1Off, y);
                dst1Off++;
                if (second)
                    o11++;
                else
                    o10++;
                continue;
            }
            if (src.v[i * SEG_INTS + SEG_FLAGS] & SEG_UL_DR) {
                if (second)
                    this.winding1 += delta;
                else
                    this.winding0 += delta;
            }
            dst0.copyFrom(dst0Off, src, i);
            this.splitSegVert(dst0, dst0Off, dst1, dst1Off, y);
            dst0Off++;
            dst1Off++;
            if (second) {
                o01++;
                o11++;
            }
            else {
                o00++;
                o10++;
            }
        }
        this.out00 = o00;
        this.out01 = o01;
        this.out10 = o10;
        this.out11 = o11;
    }
    /** @frameLoop */
    fillFlags(lines, k, count, winding) {
        if (!count)
            return winding ? FLAG_SOLID : 0;
        if (count > 1)
            return FLAG_COMPLEX | FLAG_GENERIC;
        const test = SEG_UL_DR | SEG_EXACT_LEFT;
        const flags = lines.v[k * SEG_INTS + SEG_FLAGS];
        if (((flags & test) !== test) === !(flags & SEG_DN))
            winding++;
        switch (winding) {
            case 0:
                return FLAG_COMPLEX | FLAG_REVERSE;
            case 1:
                return FLAG_COMPLEX;
            default:
                return FLAG_SOLID;
        }
    }
    /** @frameLoop */
    fillSolidArea(buf, offset, width, height, stride, set) {
        const order = this.tileOrder;
        const step = 1 << order;
        const cols = width >> order;
        const rows = height >> order;
        for (let y = 0; y < rows; y++) {
            for (let x = 0; x < cols; x++)
                this.kernels.fillSolid(buf, offset + x * step, stride, set);
            offset += stride * step;
        }
    }
    // rasterizer_fill_halfplane
    /** @frameLoop */
    fillHalfplaneArea(buf, offset, width, height, stride, a, b, c, scale, firstX = 0, firstY = 0, endX = width, endY = height) {
        const order = this.tileOrder;
        const step = 1 << order;
        if (width === step && height === step) {
            this.kernels.fillHalfplane(buf, offset, stride, a, b, c, scale);
            return;
        }
        const absA = a < 0 ? -a : a;
        const absB = b < 0 ? -b : b;
        const size = (absA + absB) * 2 ** (order + 5);
        const offs = (a + b) * 2 ** (order + 5);
        const cols = endX >> order;
        const rows = endY >> order;
        offset += firstY * stride;
        for (let y = firstY >> order; y < rows; y++) {
            for (let x = firstX >> order; x < cols; x++) {
                const cc = c - (a * x + b * y) * 2 ** (order + 6);
                const offsC = offs - cc;
                const absC = offsC < 0 ? -offsC : offsC;
                if (absC < size) {
                    this.kernels.fillHalfplane(buf, offset + x * step, stride, a, b, cc, scale);
                }
                else {
                    const set = ((Math.floor(offsC / 4294967296) ^ scale) & 0x80000000) !== 0;
                    this.kernels.fillSolid(buf, offset + x * step, stride, set);
                }
            }
            offset += stride * step;
        }
    }
    // rasterizer_fill_level: one quad-tree level, consumes the segments it was given.
    /** @frameLoop */
    fillLevel(buf, offset, width, height, stride, index, n0, n1, winding0, winding1) {
        const tile = 1 << this.tileOrder;
        const kernels = this.kernels;
        const lines = index === 0 ? this.lines0 : this.lines1;
        const offs = (index === 0 ? this.size0 : this.size1) - n0 - n1;
        const first1 = offs + n0;
        const flags0 = this.fillFlags(lines, offs, n0, winding0);
        const flags1 = this.fillFlags(lines, first1, n1, winding1);
        const flags = (flags0 | flags1) ^ FLAG_COMPLEX;
        if (flags & (FLAG_SOLID | FLAG_COMPLEX)) {
            this.fillSolidArea(buf, offset, width, height, stride, (flags & FLAG_SOLID) !== 0);
            this.setSize(index, offs);
            return;
        }
        if (!(flags & FLAG_GENERIC) && (flags0 ^ flags1) & FLAG_COMPLEX) {
            const k = flags1 & FLAG_COMPLEX ? first1 : offs;
            this.fillHalfplaneArea(buf, offset, width, height, stride, lines.v[k * SEG_INTS + SEG_A], lines.v[k * SEG_INTS + SEG_B], lines.c[k], flags & FLAG_REVERSE
                ? -lines.v[k * SEG_INTS + SEG_SCALE] | 0
                : lines.v[k * SEG_INTS + SEG_SCALE]);
            this.setSize(index, offs);
            return;
        }
        if (width === tile && height === tile) {
            if (!(flags1 & FLAG_COMPLEX)) {
                kernels.fillGeneric(buf, offset, stride, lines, offs, n0, winding0);
            }
            else if (!(flags0 & FLAG_COMPLEX)) {
                kernels.fillGeneric(buf, offset, stride, lines, first1, n1, winding1);
            }
            else {
                if (flags0 & FLAG_GENERIC) {
                    kernels.fillGeneric(buf, offset, stride, lines, offs, n0, winding0);
                }
                else {
                    kernels.fillHalfplane(buf, offset, stride, lines.v[offs * SEG_INTS + SEG_A], lines.v[offs * SEG_INTS + SEG_B], lines.c[offs], flags0 & FLAG_REVERSE
                        ? -lines.v[offs * SEG_INTS + SEG_SCALE] | 0
                        : lines.v[offs * SEG_INTS + SEG_SCALE]);
                }
                if (flags1 & FLAG_GENERIC) {
                    kernels.fillGeneric(kernels.mergeTile, 0, width, lines, first1, n1, winding1);
                }
                else {
                    kernels.fillHalfplane(kernels.mergeTile, 0, width, lines.v[first1 * SEG_INTS + SEG_A], lines.v[first1 * SEG_INTS + SEG_B], lines.c[first1], flags1 & FLAG_REVERSE
                        ? -lines.v[first1 * SEG_INTS + SEG_SCALE] | 0
                        : lines.v[first1 * SEG_INTS + SEG_SCALE]);
                }
                kernels.merge(buf, offset, stride);
            }
            this.setSize(index, offs);
            return;
        }
        const other = index === 0 ? this.lines1 : this.lines0;
        const offs1 = index === 0 ? this.size1 : this.size0;
        other.ensure(offs1 + n0 + n1);
        let offset1 = offset;
        let width1 = width;
        let height1 = height;
        this.winding0 = winding0;
        this.winding1 = winding1;
        // fillWindowLevel splits the same way, keep them in step
        if (width > height) {
            width = 1 << (31 - Math.clz32(width - 1));
            width1 -= width;
            offset1 += width;
            this.splitHorz(lines, offs, n0, n1, lines, offs, other, offs1, width * 64);
        }
        else {
            height = 1 << (31 - Math.clz32(height - 1));
            height1 -= height;
            offset1 += height * stride;
            this.splitVert(lines, offs, n0, n1, lines, offs, other, offs1, height * 64);
        }
        const a0 = this.out00;
        const a1 = this.out01;
        const b0 = this.out10;
        const b1 = this.out11;
        const nextWinding0 = this.winding0;
        const nextWinding1 = this.winding1;
        this.setSize(index, offs + a0 + a1);
        this.setSize(index ^ 1, offs1 + b0 + b1);
        this.fillLevel(buf, offset, width, height, stride, index, a0, a1, winding0, winding1);
        this.fillLevel(buf, offset1, width1, height1, stride, index ^ 1, b0, b1, nextWinding0, nextWinding1);
    }
    // fillLevel for an area at x, y from the window. What lies outside the window is dropped.
    /** @frameLoop */
    fillWindowLevel(buf, x, y, width, height, stride, index, n0, n1, winding0, winding1) {
        const lines = index === 0 ? this.lines0 : this.lines1;
        const offs = (index === 0 ? this.size0 : this.size1) - n0 - n1;
        const right = Math.min(x + width, this.windowW);
        const bottom = Math.min(y + height, this.windowH);
        const left = Math.max(x, 0);
        const top = Math.max(y, 0);
        if (left >= right || top >= bottom) {
            this.setSize(index, offs);
            return;
        }
        // also every single tile, as the window is made of whole tiles
        if (right - left === width && bottom - top === height) {
            const at = y * stride + x;
            this.fillLevel(buf, at, width, height, stride, index, n0, n1, winding0, winding1);
            return;
        }
        const first1 = offs + n0;
        const flags0 = this.fillFlags(lines, offs, n0, winding0);
        const flags1 = this.fillFlags(lines, first1, n1, winding1);
        const flags = (flags0 | flags1) ^ FLAG_COMPLEX;
        if (flags & (FLAG_SOLID | FLAG_COMPLEX)) {
            const at = top * stride + left;
            const set = (flags & FLAG_SOLID) !== 0;
            this.fillSolidArea(buf, at, right - left, bottom - top, stride, set);
            this.setSize(index, offs);
            return;
        }
        if (!(flags & FLAG_GENERIC) && (flags0 ^ flags1) & FLAG_COMPLEX) {
            const k = flags1 & FLAG_COMPLEX ? first1 : offs;
            this.fillHalfplaneArea(buf, y * stride + x, width, height, stride, lines.v[k * SEG_INTS + SEG_A], lines.v[k * SEG_INTS + SEG_B], lines.c[k], flags & FLAG_REVERSE
                ? -lines.v[k * SEG_INTS + SEG_SCALE] | 0
                : lines.v[k * SEG_INTS + SEG_SCALE], left - x, top - y, right - x, bottom - y);
            this.setSize(index, offs);
            return;
        }
        const other = index === 0 ? this.lines1 : this.lines0;
        const offs1 = index === 0 ? this.size1 : this.size0;
        other.ensure(offs1 + n0 + n1);
        let x1 = x;
        let y1 = y;
        let width1 = width;
        let height1 = height;
        this.winding0 = winding0;
        this.winding1 = winding1;
        if (width > height) {
            width = 1 << (31 - Math.clz32(width - 1));
            width1 -= width;
            x1 += width;
            this.splitHorz(lines, offs, n0, n1, lines, offs, other, offs1, width * 64);
        }
        else {
            height = 1 << (31 - Math.clz32(height - 1));
            height1 -= height;
            y1 += height;
            this.splitVert(lines, offs, n0, n1, lines, offs, other, offs1, height * 64);
        }
        const a0 = this.out00;
        const a1 = this.out01;
        const b0 = this.out10;
        const b1 = this.out11;
        const w0 = this.winding0;
        const w1 = this.winding1;
        this.setSize(index, offs + a0 + a1);
        this.setSize(index ^ 1, offs1 + b0 + b1);
        this.fillWindowLevel(buf, x, y, width, height, stride, index, a0, a1, winding0, winding1);
        this.fillWindowLevel(buf, x1, y1, width1, height1, stride, index ^ 1, b0, b1, w0, w1);
    }
    /** @frameLoop */
    setSize(index, size) {
        if (index === 0)
            this.size0 = size;
        else
            this.size1 = size;
    }
}
