// The outline stroker of the module (c/ass_stroke.c) behind the interface core takes. The path goes
// into the module scratch, and both result outlines are read back before the scratch is released.
const TYPESCRIPT = -1;
const OK = 1;
export class WasmAssStrokeKernel {
    memory;
    bytes;
    ints;
    inputCall;
    strokeCall;
    doneCall;
    // byte offset of the result: the counts of both outlines, then the offsets of their buffers
    result;
    /** Points and segments of the two outlines of the last stroke. */
    counts = new Int32Array(4);
    constructor(memory, exports) {
        this.memory = memory;
        this.bytes = new Uint8Array(memory.buffer);
        this.ints = new Int32Array(memory.buffer);
        this.inputCall = exports['wasm_ass_stroke_input'];
        this.strokeCall = exports['wasm_ass_stroke'];
        this.doneCall = exports['wasm_ass_stroke_done'];
        this.result = exports['wasm_ass_stroke_result']();
    }
    /**
     * Strokes a path like `OutlineStroker.stroke`: 1 when it worked, 0 when it failed, -1 when
     * TypeScript has to stroke it. After 1 the counts hold the result and `copyOutlines` must follow.
     */
    stroke(pointsX, pointsY, segments, nPoints, nSegments, xBorder, yBorder, precision) {
        const ptr = this.inputCall(nPoints, nSegments);
        if (!ptr)
            return TYPESCRIPT;
        this.views();
        const at = ptr >> 2;
        // frame-loop-ignore: views of the path, once per border the cache has not seen
        this.ints.set(pointsX.subarray(0, nPoints), at);
        // frame-loop-ignore: same as above
        this.ints.set(pointsY.subarray(0, nPoints), at + nPoints);
        // frame-loop-ignore: same as above
        this.bytes.set(segments.subarray(0, nSegments), ptr + 8 * nPoints);
        const status = this.strokeCall(xBorder, yBorder, precision);
        if (status !== OK) {
            this.doneCall();
            return status;
        }
        this.views();
        const r = this.result >> 2;
        for (let i = 0; i < 4; i++)
            this.counts[i] = this.ints[r + i];
        return status;
    }
    /** Copies both outlines of the last stroke, then releases its scratch. */
    copyOutlines(x0, y0, s0, x1, y1, s1) {
        const r = this.result >> 2;
        const ints = this.ints;
        const n0 = this.counts[0];
        const k0 = this.counts[1];
        const n1 = this.counts[2];
        const k1 = this.counts[3];
        const px0 = ints[r + 4] >> 2;
        const py0 = ints[r + 5] >> 2;
        const ps0 = ints[r + 6];
        const px1 = ints[r + 7] >> 2;
        const py1 = ints[r + 8] >> 2;
        const ps1 = ints[r + 9];
        // frame-loop-ignore: views of the outlines, once per border the cache has not seen
        x0.set(ints.subarray(px0, px0 + n0));
        // frame-loop-ignore: same as above
        y0.set(ints.subarray(py0, py0 + n0));
        // frame-loop-ignore: same as above
        s0.set(this.bytes.subarray(ps0, ps0 + k0));
        // frame-loop-ignore: same as above
        x1.set(ints.subarray(px1, px1 + n1));
        // frame-loop-ignore: same as above
        y1.set(ints.subarray(py1, py1 + n1));
        // frame-loop-ignore: same as above
        s1.set(this.bytes.subarray(ps1, ps1 + k1));
        this.doneCall();
    }
    // a grown memory detaches the old buffer, which leaves the views with length 0
    views() {
        if (this.bytes.length !== 0)
            return;
        // frame-loop-ignore: only after the memory grew
        this.bytes = new Uint8Array(this.memory.buffer);
        // frame-loop-ignore: same as above
        this.ints = new Int32Array(this.memory.buffer);
    }
}
