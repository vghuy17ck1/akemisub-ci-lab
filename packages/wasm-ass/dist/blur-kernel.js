// The cascade blur of the module (c/ass_blur.c) behind the interface the blur of @akemisub/core
// takes. The page copies the mask in, the module runs every pass, and the page copies it out.
const METHOD_BYTES = 24; // struct BlurMethod: level, radius, then 8 int16 coefficients
export class WasmAssBlurKernel {
    memory;
    large;
    params;
    input;
    run;
    runTo;
    /** Masks blurred from one block of the module memory into another. */
    inPlace = 0;
    bytes;
    ints;
    shorts;
    constructor(memory, exports, large = null) {
        this.memory = memory;
        this.large = large;
        this.params = exports['wasm_ass_blur_params']();
        this.input = exports['wasm_ass_blur_input'];
        this.run = exports['wasm_ass_blur'];
        this.runTo = exports['wasm_ass_blur_to'];
        this.bytes = new Uint8Array(memory.buffer);
        this.ints = new Int32Array(memory.buffer);
        this.shorts = new Int16Array(memory.buffer);
    }
    /**
     * Blurs the w x h mask in `buffer` and returns the result, outStride x outH bytes in the module
     * memory (valid until the next call), or null when the module cannot hold it.
     */
    blur(buffer, w, h, stride, bx, by, outStride, outH) {
        const own = this.blurOwn(buffer, w, h, stride, bx, by, outStride, outH);
        if (own)
            return own;
        const large = this.large?.();
        return large?.blurOwn(buffer, w, h, stride, bx, by, outStride, outH) ?? null;
    }
    blurOwn(buffer, w, h, stride, bx, by, outStride, outH) {
        const size = stride * h;
        const inPtr = this.input(size, outStride * outH);
        if (!inPtr)
            return null;
        // a grown memory detaches the old buffer, which leaves the views empty
        if (this.bytes.length === 0)
            this.refreshViews();
        this.bytes.set(buffer.length === size ? buffer : buffer.subarray(0, size), inPtr);
        this.setMethod(0, bx);
        this.setMethod(METHOD_BYTES, by);
        const out = this.run(w, h, stride, outStride, outH);
        if (!out)
            return null;
        if (this.bytes.length === 0)
            this.refreshViews();
        return this.bytes.subarray(out, out + outStride * outH);
    }
    /**
     * Blurs `input` into `output` when both are blocks of the module memory and `output` holds
     * outStride x outH bytes. False otherwise, with `output` untouched.
     */
    blurTo(input, w, h, stride, bx, by, output, outStride, outH) {
        const buffer = this.memory.buffer;
        if (input.buffer !== buffer || output.buffer !== buffer)
            return false;
        if (input.length < stride * h || output.length < outStride * outH)
            return false;
        this.setMethod(0, bx);
        this.setMethod(METHOD_BYTES, by);
        const ok = this.runTo(input.byteOffset, output.byteOffset, w, h, stride, outStride, outH);
        if (!ok)
            return false;
        this.inPlace++;
        return true;
    }
    setMethod(offset, method) {
        const at = (this.params + offset) >> 2;
        this.ints[at] = method.level;
        this.ints[at + 1] = method.radius;
        this.shorts.set(method.coeff, (this.params + offset + 8) >> 1);
    }
    refreshViews() {
        // frame-loop-ignore: only after the memory grew
        this.bytes = new Uint8Array(this.memory.buffer);
        // frame-loop-ignore: same as above
        this.ints = new Int32Array(this.memory.buffer);
        // frame-loop-ignore: same as above
        this.shorts = new Int16Array(this.memory.buffer);
    }
}
