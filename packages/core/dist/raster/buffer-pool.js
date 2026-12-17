// Mask buffers of evicted cache entries, handed out again instead of a new array per cache miss.
// An evicted buffer can still be read by the plan of the frame that evicted it, so it waits in
// `held` until the next frame that builds a plan, then moves to the free lists.
const SIZE_STEP_BITS = 2; // four classes per power of two
const MIN_STEP = 256;
const SPILL_CLASSES = 3;
/** Buffers up to this size are cut from a slab, larger ones are arrays of their own. */
export const SLAB_MAX_BUFFER = 16 * 1024;
export const SLAB_BYTES = 256 * 1024;
const EMPTY = new Uint8Array(0);
class FreeList {
    items = [];
    count = 0;
}
export const BUFFER_POOL_BYTES = 16 * 1024 * 1024;
export class BufferPool {
    /** The most bytes kept, free and held together. */
    maxBytes;
    /** Without slabs every buffer is its own array, so a kept one holds no other memory. */
    slabs = true;
    /** Test hook: a taken buffer is filled with this byte first, to show code that reads stale bytes. */
    poison = -1;
    takes = 0;
    reused = 0;
    slabsMade = 0;
    slab = EMPTY;
    slabUsed = 0;
    free = new Map();
    region;
    held = [];
    heldCount = 0;
    bytes = 0;
    /** With a region, buffers are cut from it when they fit, and go back to it. Else heap arrays. */
    constructor(maxBytes = BUFFER_POOL_BYTES, region = null) {
        this.maxBytes = maxBytes;
        this.region = region;
    }
    /** The length of the buffer `take` gives for `size`: sizes share a class to make reuse likely. @frameLoop */
    static classSize(size) {
        if (size <= 0)
            return 0;
        const step = Math.max(MIN_STEP, (0x80000000 >>> Math.clz32(size)) >>> SIZE_STEP_BITS);
        return Math.ceil(size / step) * step;
    }
    /** A buffer of at least `size` bytes with unspecified contents. @frameLoop */
    take(size) {
        this.takes++;
        const cut = this.region?.take(size);
        if (cut) {
            if (this.poison >= 0)
                cut.fill(this.poison);
            return cut;
        }
        const length = BufferPool.classSize(size);
        // a free buffer a class or two larger does as well
        let want = length;
        for (let tries = 0; tries < SPILL_CLASSES; tries++) {
            const list = this.free.get(want);
            if (list && list.count > 0) {
                const buffer = list.items[--list.count];
                list.items[list.count] = EMPTY;
                this.bytes -= want;
                this.reused++;
                if (this.poison >= 0)
                    buffer.fill(this.poison);
                return buffer;
            }
            want = BufferPool.classSize(want + 1);
        }
        if (this.slabs && length <= SLAB_MAX_BUFFER)
            return this.cut(length);
        // frame-loop-ignore: nothing of this size to reuse, so it is a new one
        return new Uint8Array(length);
    }
    // A view of a slab costs less than an array of its own. A slab stays alive while any of its views does.
    /** @frameLoop */
    cut(length) {
        if (this.slabUsed + length > this.slab.length) {
            // frame-loop-ignore: one slab serves many small buffers
            this.slab = new Uint8Array(SLAB_BYTES);
            this.slabUsed = 0;
            this.slabsMade++;
        }
        const start = this.slabUsed;
        this.slabUsed += length;
        // frame-loop-ignore: a view of the slab
        return this.slab.subarray(start, this.slabUsed);
    }
    /** Gives a buffer back. It is reused only after `releaseHeld`. Other lengths are dropped. @frameLoop */
    retire(buffer) {
        if (this.region?.owns(buffer)) {
            this.held[this.heldCount++] = buffer;
            return;
        }
        const length = buffer.length;
        if (length === 0 || BufferPool.classSize(length) !== length)
            return;
        if (this.bytes + length > this.maxBytes)
            return;
        this.bytes += length;
        this.held[this.heldCount++] = buffer;
    }
    /** The plan that could read the held buffers is gone, so they can be taken now. @frameLoop */
    releaseHeld() {
        for (let i = 0; i < this.heldCount; i++) {
            const buffer = this.held[i];
            if (this.region?.owns(buffer)) {
                this.region.release(buffer);
                this.held[i] = EMPTY;
                continue;
            }
            let list = this.free.get(buffer.length);
            if (!list) {
                // frame-loop-ignore: one list per buffer size, made once
                list = new FreeList();
                this.free.set(buffer.length, list);
            }
            list.items[list.count++] = buffer;
            this.held[i] = EMPTY;
        }
        this.heldCount = 0;
    }
    /** Retires a buffer that was cut from the region, and ignores any other. @frameLoop */
    retireRegion(buffer) {
        if (this.region?.owns(buffer))
            this.retire(buffer);
    }
    /** Test hook: true when the pool holds this very array, free or held. */
    has(buffer) {
        for (let i = 0; i < this.heldCount; i++)
            if (this.held[i] === buffer)
                return true;
        const list = this.free.get(buffer.length);
        if (!list)
            return false;
        for (let i = 0; i < list.count; i++)
            if (list.items[i] === buffer)
                return true;
        return false;
    }
    get heldBuffers() {
        return this.heldCount;
    }
}
