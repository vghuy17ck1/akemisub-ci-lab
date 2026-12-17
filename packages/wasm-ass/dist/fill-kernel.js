// The scan conversion of the module (c/ass_rasterizer.c) behind the interface the rasterizer of
// @akemisub/core takes. The module can make the lines of an outline itself and keep them (the
// `lines` group), or take the lines of a bitmap from the page once. It splits them, draws every
// tile into its own buffer, and the page copies the bitmap out once.
const SEGMENT_BYTES = 40; // struct segment: c as two ints, then a, b, scale, flags and the box
const SEGMENT_INTS = SEGMENT_BYTES / 4;
const SOURCE_INTS = 8; // ints per segment of WasmAssSegments.v
const TWO_POW_32 = 4294967296;
// as in @akemisub/core
const LINES_OK = 0;
const LINES_LIMIT = 2;
const MAX_COORD = 1 << 21; // as in c/ass_rasterizer.c
const MATRIX_BYTES = 72; // nine doubles ahead of the points, as in c/ass_rasterizer.c
/** The scan conversion for one tile size. */
export class WasmAssFillKernel {
    lines;
    /** Bitmaps drawn straight into a block of the module memory. */
    inPlace = 0;
    memory;
    large;
    // holds the current lines when they are too many for this instance
    using = null;
    path0 = null;
    rst;
    load;
    fillCall;
    fillToCall;
    outlineInput;
    setOutlineCall;
    shapeInput;
    shapeCall;
    countCall;
    firstCall;
    linesCall;
    boxPtr;
    // views of the whole memory, made again when it grows
    doubles;
    ints;
    bytes;
    constructor(memory, exports, tileOrder, lines, large = null) {
        this.memory = memory;
        this.large = large;
        this.lines = lines;
        this.rst = exports['wasm_ass_rasterizer'](tileOrder);
        this.load = exports['wasm_ass_load'];
        this.fillCall = exports['wasm_ass_fill'];
        this.fillToCall = exports['wasm_ass_fill_to'];
        this.outlineInput = lines
            ? exports['wasm_ass_outline_input']
            : null;
        this.setOutlineCall = lines ? exports['wasm_ass_set_outline'] : null;
        this.shapeInput = lines ? exports['wasm_ass_shape_input'] : null;
        this.shapeCall = lines ? exports['wasm_ass_shape'] : null;
        this.countCall = lines ? exports['wasm_ass_count'] : null;
        this.firstCall = lines ? exports['wasm_ass_first'] : null;
        this.linesCall = lines ? exports['wasm_ass_lines'] : null;
        this.boxPtr = lines ? exports['wasm_ass_bbox'](this.rst) : 0;
        this.doubles = new Float64Array(memory.buffer);
        this.ints = new Int32Array(memory.buffer);
        this.bytes = new Uint8Array(memory.buffer);
    }
    get count() {
        if (this.using)
            return this.using.count;
        return this.countCall(this.rst);
    }
    get first() {
        if (this.using)
            return this.using.first;
        return this.firstCall(this.rst);
    }
    setOutline(path, extra, outlineError) {
        if (!extra) {
            this.using = null;
            this.path0 = path;
        }
        if (this.using)
            return this.using.setOutlineOwn(path, true, outlineError);
        const status = this.setOutlineOwn(path, extra, outlineError);
        if (status !== LINES_LIMIT)
            return status;
        const large = this.large?.();
        if (!large)
            return LINES_LIMIT;
        if (extra) {
            const first = large.setOutlineOwn(this.path0, false, outlineError);
            if (first !== LINES_OK)
                return LINES_LIMIT;
        }
        const again = large.setOutlineOwn(path, extra, outlineError);
        if (again === LINES_OK)
            this.using = large;
        return again;
    }
    setOutlineOwn(path, extra, outlineError) {
        const n = path.nPoints;
        const ptr = this.outlineInput(n, path.nSegments);
        if (!ptr)
            return LINES_LIMIT;
        this.refresh();
        const ints = this.ints;
        const px = path.pointsX;
        const py = path.pointsY;
        const x = ptr >> 2;
        const y = x + n;
        for (let i = 0; i < n; i++) {
            ints[x + i] = px[i];
            ints[y + i] = py[i];
        }
        const bytes = this.bytes;
        const seg = path.segments;
        const s = ptr + 8 * n;
        for (let i = 0; i < path.nSegments; i++)
            bytes[s + i] = seg[i];
        return this.setOutlineCall(this.rst, extra ? 1 : 0, outlineError, n, path.nSegments);
    }
    shape(src0, src1, m, persp, outlineError) {
        this.using = null;
        const status = this.shapeOwn(src0, src1, m, persp, outlineError);
        if (status !== LINES_LIMIT)
            return status;
        const large = this.large?.();
        if (!large)
            return LINES_LIMIT;
        const again = large.shapeOwn(src0, src1, m, persp, outlineError);
        if (again === LINES_OK)
            this.using = large;
        return again;
    }
    // the first n items of a, as a itself when that is all of it
    static head(a, n) {
        // frame-loop-ignore: a view only for an outline with spare room
        return a.length === n ? a : a.subarray(0, n);
    }
    shapeOwn(src0, src1, m, persp, outlineError) {
        const n0 = src0.nPoints;
        const n1 = src1.nPoints;
        const ns0 = src0.nSegments;
        const ns1 = src1.nSegments;
        const ptr = this.shapeInput(n0, ns0, n1, ns1);
        if (!ptr)
            return LINES_LIMIT;
        this.refresh();
        const doubles = this.doubles;
        const d = ptr >> 3;
        for (let i = 0; i < 9; i++)
            doubles[d + i] = m[i];
        const ints = this.ints;
        const x0 = (ptr + MATRIX_BYTES) >> 2;
        const y0 = x0 + n0;
        const x1 = y0 + n0;
        const y1 = x1 + n1;
        // set copies at memcpy speed; a cached outline is sized exactly and needs no view
        ints.set(WasmAssFillKernel.head(src0.pointsX, n0), x0);
        ints.set(WasmAssFillKernel.head(src0.pointsY, n0), y0);
        ints.set(WasmAssFillKernel.head(src1.pointsX, n1), x1);
        ints.set(WasmAssFillKernel.head(src1.pointsY, n1), y1);
        const s = (y1 + n1) << 2;
        const bytes = this.bytes;
        bytes.set(WasmAssFillKernel.head(src0.segments, ns0), s);
        bytes.set(WasmAssFillKernel.head(src1.segments, ns1), s + ns0);
        return this.shapeCall(this.rst, persp ? 1 : 0, outlineError, n0, ns0, n1, ns1);
    }
    readBox(out) {
        if (this.using) {
            this.using.readBox(out);
            return;
        }
        this.refresh();
        const k = this.boxPtr >> 2;
        out.xMin = this.ints[k];
        out.yMin = this.ints[k + 1];
        out.xMax = this.ints[k + 2];
        out.yMax = this.ints[k + 3];
    }
    capture() {
        if (this.using)
            return this.using.capture();
        const ptr = this.linesCall(this.rst);
        return this.memory.buffer.slice(ptr, ptr + this.count * SEGMENT_BYTES);
    }
    restore(buffer, count, first, bbox) {
        this.using = null;
        if (this.restoreOwn(buffer, count, first, bbox))
            return true;
        const large = this.large?.();
        if (!large?.restoreOwn(buffer, count, first, bbox))
            return false;
        this.using = large;
        return true;
    }
    restoreOwn(buffer, count, first, bbox) {
        const ptr = this.load(this.rst, count, first, bbox.xMin, bbox.yMin, bbox.xMax, bbox.yMax);
        if (!ptr && count > 0)
            return false;
        this.refresh();
        // frame-loop-ignore: a view of the received lines
        this.bytes.set(new Uint8Array(buffer, 0, count * SEGMENT_BYTES), ptr);
        return true;
    }
    fillLines(buf, x0, y0, width, height, stride) {
        const using = this.using ?? this;
        return using.fillLinesOwn(buf, x0, y0, width, height, stride);
    }
    fillLinesOwn(buf, x0, y0, width, height, stride) {
        // a block of the module memory is drawn in place, any other buffer gets a copy
        if (buf.buffer === this.memory.buffer && buf.length >= stride * height) {
            if (this.fillToCall(this.rst, buf.byteOffset, x0, y0, width, height, stride) === 0)
                return false;
            this.inPlace++;
            return true;
        }
        const out = this.fillCall(this.rst, x0, y0, width, height, stride);
        if (!out)
            return false;
        this.refresh();
        // frame-loop-ignore: a view of the output
        buf.set(this.bytes.subarray(out, out + stride * height));
        return true;
    }
    fill(buf, x0, y0, width, height, stride, lines, count, first, bbox) {
        // past this the lines of the page are not exact, and the module would draw other bytes
        if (bbox.xMin <= -MAX_COORD || bbox.yMin <= -MAX_COORD)
            return false;
        if (bbox.xMax >= MAX_COORD || bbox.yMax >= MAX_COORD)
            return false;
        if (this.fillOwn(buf, x0, y0, width, height, stride, lines, count, first, bbox))
            return true;
        const large = this.large?.();
        return large?.fillOwn(buf, x0, y0, width, height, stride, lines, count, first, bbox) ?? false;
    }
    fillOwn(buf, x0, y0, width, height, stride, lines, count, first, bbox) {
        const ptr = this.load(this.rst, count, first, bbox.xMin, bbox.yMin, bbox.xMax, bbox.yMax);
        if (!ptr && count > 0)
            return false;
        this.refresh();
        const ints = this.ints;
        const v = lines.v;
        let o = ptr >> 2;
        let f = 0;
        for (let k = 0; k < count; k++) {
            const c = lines.c[k];
            const hi = Math.floor(c / TWO_POW_32);
            ints[o] = c - hi * TWO_POW_32;
            ints[o + 1] = hi;
            ints[o + 2] = v[f];
            ints[o + 3] = v[f + 1];
            ints[o + 4] = v[f + 2];
            ints[o + 5] = v[f + 3];
            ints[o + 6] = v[f + 4];
            ints[o + 7] = v[f + 5];
            ints[o + 8] = v[f + 6];
            ints[o + 9] = v[f + 7];
            f += SOURCE_INTS;
            o += SEGMENT_INTS;
        }
        return this.fillLinesOwn(buf, x0, y0, width, height, stride);
    }
    refresh() {
        // a grown memory detaches the old buffer, which leaves the views with length 0
        if (this.ints.length !== 0)
            return;
        // frame-loop-ignore: the memory grew, which happens a few times in the life of the module
        this.doubles = new Float64Array(this.memory.buffer);
        // frame-loop-ignore: same
        this.ints = new Int32Array(this.memory.buffer);
        // frame-loop-ignore: same
        this.bytes = new Uint8Array(this.memory.buffer);
    }
}
