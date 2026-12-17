// The drawing parser of the module (c/ass_drawing.c) behind the interface core takes. The text goes
// into the module scratch as ASCII, and the outline is read back before the scratch is released.
const TYPESCRIPT = -1;
export class WasmAssDrawingKernel {
    memory;
    bytes;
    ints;
    encoder = new TextEncoder();
    inputCall;
    parseCall;
    doneCall;
    // byte offset of the result: points, segments, the box, then the offsets of the outline buffers
    result;
    pointCount = 0;
    segmentCount = 0;
    /** xMin, yMin, xMax, yMax of the last parse. */
    cbox = new Int32Array(4);
    constructor(memory, exports) {
        this.memory = memory;
        this.bytes = new Uint8Array(memory.buffer);
        this.ints = new Int32Array(memory.buffer);
        this.inputCall = exports['wasm_ass_drawing_input'];
        this.parseCall = exports['wasm_ass_drawing_parse'];
        this.doneCall = exports['wasm_ass_drawing_done'];
        this.result = exports['wasm_ass_drawing_result']();
    }
    /**
     * Parses `text` like `parseAssDrawing`: 1 when it parsed, 0 when it failed, -1 when TypeScript
     * has to parse it. The outline stays readable through `copyOutline` until the next call.
     */
    parse(text) {
        const length = text.length;
        const ptr = this.inputCall(length);
        if (!ptr)
            return TYPESCRIPT;
        this.views();
        // frame-loop-ignore: a view of the input, once per drawing the cache has not seen
        const done = this.encoder.encodeInto(text, this.bytes.subarray(ptr, ptr + length));
        // text with other than ASCII characters reads differently as bytes
        if (done.read !== length || done.written !== length) {
            this.doneCall();
            return TYPESCRIPT;
        }
        const status = this.parseCall();
        if (status === TYPESCRIPT) {
            this.doneCall();
            return TYPESCRIPT;
        }
        this.views();
        const r = this.result >> 2;
        const ints = this.ints;
        this.pointCount = ints[r];
        this.segmentCount = ints[r + 1];
        this.cbox[0] = ints[r + 2];
        this.cbox[1] = ints[r + 3];
        this.cbox[2] = ints[r + 4];
        this.cbox[3] = ints[r + 5];
        return status;
    }
    /** Copies the outline of the last parse, then releases its scratch. */
    copyOutline(pointsX, pointsY, segments) {
        const r = this.result >> 2;
        const ints = this.ints;
        const x = ints[r + 6] >> 2;
        const y = ints[r + 7] >> 2;
        const s = ints[r + 8];
        // frame-loop-ignore: views of the outline, once per drawing the cache has not seen
        pointsX.set(ints.subarray(x, x + this.pointCount));
        // frame-loop-ignore: same as above
        pointsY.set(ints.subarray(y, y + this.pointCount));
        // frame-loop-ignore: same as above
        segments.set(this.bytes.subarray(s, s + this.segmentCount));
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
