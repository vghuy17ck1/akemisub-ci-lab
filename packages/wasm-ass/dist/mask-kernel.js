// The mask operations of the module (c/ass_bitmap.c) behind the interface core takes: adding masks
// into one and shifting a mask by a fraction of a pixel. The masks live in the shared buffer of the
// module for the length of one operation.
const ALIGN = 16;
export class WasmAssMaskKernel {
    memory;
    bytes;
    beginCall;
    addCall;
    reserveCall;
    shiftCall;
    clipCall;
    shiftAtCall;
    shiftToCall;
    fixCall;
    addAtCall;
    /** Adds done on blocks of the module memory, with no copy. */
    addsInPlace = 0;
    /** Shifts done on blocks of the module memory, with no copy. */
    shiftsInPlace = 0;
    /** Sources and clips of a vector clip that were read where they are, with no copy. */
    clipsInPlace = 0;
    base = 0;
    dstSize = 0;
    dstStride = 0;
    stage = 0;
    constructor(memory, exports) {
        this.memory = memory;
        this.bytes = new Uint8Array(memory.buffer);
        this.beginCall = exports['wasm_ass_mask_begin'];
        this.addCall = exports['wasm_ass_mask_add'];
        this.reserveCall = exports['wasm_ass_mask_reserve'];
        this.shiftCall = exports['wasm_ass_shift_bitmap'];
        this.shiftAtCall = exports['wasm_ass_shift_at'];
        this.shiftToCall = exports['wasm_ass_shift_to'];
        this.addAtCall = exports['wasm_ass_add_at'];
        this.fixCall = exports['wasm_ass_fix_outline'];
        this.clipCall = exports['wasm_ass_clip_blend'];
    }
    // A grown memory detaches the old buffer, which leaves the view empty
    live() {
        // frame-loop-ignore: only after the memory grew
        if (this.bytes.length === 0)
            this.bytes = new Uint8Array(this.memory.buffer);
        return this.bytes;
    }
    /** Starts an empty destination of dstStride x dstH, for sources up to srcMax bytes. */
    begin(dstStride, dstH, srcMax) {
        this.dstSize = dstStride * dstH;
        this.dstStride = dstStride;
        this.base = this.beginCall(this.dstSize, srcMax);
        this.stage = this.base + ((this.dstSize + ALIGN - 1) & ~(ALIGN - 1));
        return this.base !== 0;
    }
    /** Adds a w x h source with saturation into the destination at (x, y). */
    add(src, srcStride, w, h, x, y) {
        const size = srcStride * h;
        this.live().set(src.length === size ? src : src.subarray(0, size), this.stage);
        this.addCall(this.dstSize, this.dstStride, x, y, srcStride, w, h);
    }
    /** Copies the destination out. */
    finish(dst) {
        dst.set(this.live().subarray(this.base, this.base + this.dstSize));
    }
    /** Shifts a mask in place by fractions of a pixel in 1/64. False when it does not fit. */
    shift(buf, w, h, stride, shiftX, shiftY) {
        const size = stride * h;
        if (buf.buffer === this.memory.buffer && buf.length >= size) {
            this.shiftAtCall(buf.byteOffset, w, h, stride, shiftX, shiftY);
            this.shiftsInPlace++;
            return true;
        }
        const ptr = this.reserveCall(size);
        if (!ptr)
            return false;
        const mem = this.live();
        mem.set(buf.length === size ? buf : buf.subarray(0, size), ptr);
        this.shiftCall(w, h, stride, shiftX, shiftY);
        buf.set(mem.subarray(ptr, ptr + size));
        return true;
    }
    holds(buf) {
        return buf.buffer === this.memory.buffer;
    }
    /**
     * A copy of src (stride x h bytes) shifted into dst, when both are blocks of the module memory.
     * False otherwise, with dst untouched.
     */
    shiftTo(dst, src, w, h, stride, shiftX, shiftY) {
        const size = stride * h;
        const buffer = this.memory.buffer;
        if (dst.buffer !== buffer || src.buffer !== buffer)
            return false;
        if (dst.length < size || src.length < size)
            return false;
        this.shiftToCall(dst.byteOffset, src.byteOffset, w, h, stride, shiftX, shiftY);
        this.shiftsInPlace++;
        return true;
    }
    /**
     * Adds a w x h source into dst at (x, y) with saturation, when both are blocks of the module
     * memory. False otherwise, with dst untouched.
     */
    addTo(dst, dstStride, x, y, src, srcStride, w, h) {
        const buffer = this.memory.buffer;
        if (dst.buffer !== buffer || src.buffer !== buffer)
            return false;
        if (x < 0 || y < 0 || w <= 0 || h <= 0)
            return false;
        if (dst.length < (y + h - 1) * dstStride + x + w)
            return false;
        if (src.length < (h - 1) * srcStride + w)
            return false;
        this.addAtCall(dst.byteOffset, dstStride, x, y, src.byteOffset, srcStride, w, h);
        this.addsInPlace++;
        return true;
    }
    /**
     * `fix_outline` in place over a w x h window of g and o, when both are blocks of the module
     * memory and hold the window. False otherwise, with o untouched.
     */
    fixOutlineTo(g, gOffset, gStride, o, oOffset, oStride, w, h) {
        const buffer = this.memory.buffer;
        if (g.buffer !== buffer || o.buffer !== buffer || w <= 0 || h <= 0)
            return false;
        if (gOffset < 0 || g.length < gOffset + (h - 1) * gStride + w)
            return false;
        if (oOffset < 0 || o.length < oOffset + (h - 1) * oStride + w)
            return false;
        this.fixCall(g.byteOffset + gOffset, gStride, o.byteOffset + oOffset, oStride, w, h);
        return true;
    }
    /**
     * dst = (src * clip + 255) >> 8 over a w x h window. The windows start at srcOffset and
     * clipOffset and have their own strides. False when it does not fit.
     */
    mulClip(dst, dstStride, src, srcOffset, srcStride, clip, clipOffset, clipStride, w, h) {
        const dstLen = dstStride * (h - 1) + w;
        const srcLen = srcStride * (h - 1) + w;
        const clipLen = clipStride * (h - 1) + w;
        const srcAt = (dstLen + ALIGN - 1) & ~(ALIGN - 1);
        const clipAt = srcAt + ((srcLen + ALIGN - 1) & ~(ALIGN - 1));
        const ptr = this.reserveCall(clipAt + clipLen);
        if (!ptr)
            return false;
        this.live().fill(0, ptr, ptr + dstLen);
        const srcPos = this.place(src, srcOffset, srcLen, ptr, srcAt);
        const clipPos = this.place(clip, clipOffset, clipLen, ptr, clipAt);
        this.clipCall(0, dstStride, srcPos, srcStride, clipPos, clipStride, w, h, 0);
        const mem = this.live();
        dst.set(mem.subarray(ptr, ptr + dstLen));
        return true;
    }
    /**
     * buf = (buf * (255 - clip) + 255) >> 8 in place over a w x h window that starts at bufOffset.
     * False when it does not fit, and buf is untouched.
     */
    imulClip(buf, bufOffset, bufStride, clip, clipOffset, clipStride, w, h) {
        const bufLen = bufStride * (h - 1) + w;
        const clipLen = clipStride * (h - 1) + w;
        const clipAt = (bufLen + ALIGN - 1) & ~(ALIGN - 1);
        const ptr = this.reserveCall(clipAt + clipLen);
        if (!ptr)
            return false;
        const mem = this.live();
        mem.set(buf.subarray(bufOffset, bufOffset + bufLen), ptr);
        const clipPos = this.place(clip, clipOffset, clipLen, ptr, clipAt);
        this.clipCall(0, bufStride, 0, 0, clipPos, clipStride, w, h, 1);
        buf.set(mem.subarray(ptr, ptr + bufLen), bufOffset);
        return true;
    }
    // Where the bytes are, from ptr: a block of the module memory stays, anything else is copied to at.
    place(buf, offset, length, ptr, at) {
        if (buf.buffer === this.memory.buffer) {
            this.clipsInPlace++;
            return buf.byteOffset + offset - ptr;
        }
        // frame-loop-ignore: a view of the copied bytes
        this.live().set(buf.subarray(offset, offset + length), ptr + at);
        return at;
    }
}
