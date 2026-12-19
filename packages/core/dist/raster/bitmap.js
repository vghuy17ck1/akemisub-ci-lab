const INT_MAX = 0x7fffffff;
// Shared by every bitmap that has no pixels yet. A zero length view takes no writes.
const EMPTY = new Uint8Array(0);
/** Port of the Bitmap struct and ass_alloc_bitmap / ass_copy_bitmap in ass_bitmap.c. */
export class Bitmap {
    /** The mask of a composite that cannot have one. Shared, so it is not written. */
    static NONE = new Bitmap();
    /** Unique per finished mask that is kept, 0 otherwise. Lets a GPU backend keep the upload. */
    id = 0;
    left = 0;
    top = 0;
    w = 0;
    h = 0;
    stride = 0;
    buffer = EMPTY;
    align;
    pool;
    /**
     * alignOrder is the row alignment as a power of two (4 for libass' C engine). With a pool, a
     * buffer that has to grow comes from it, and `allocate` leaves old bytes in it.
     */
    constructor(alignOrder = 4, pool = null) {
        this.align = 1 << alignOrder;
        this.pool = pool;
    }
    /** False for a size that ass_alloc_bitmap refuses. @frameLoop */
    static fits(w, h, align = 16) {
        return Math.ceil(w / align) * align <= (INT_MAX - align) / Math.max(h, 1);
    }
    /** The row stride of a bitmap w pixels wide. @frameLoop */
    strideFor(w) {
        return Math.ceil(w / this.align) * this.align;
    }
    /**
     * Sizes the bitmap to w x h and grows the buffer only when it is too small.
     * @returns false when the size does not fit in an int, like ass_alloc_bitmap
     * @frameLoop
     */
    ensure(w, h, zero) {
        const align = this.align;
        const stride = Math.ceil(w / align) * align;
        if (stride > (INT_MAX - align) / Math.max(h, 1))
            return false;
        const size = stride * h;
        if (size > this.buffer.length) {
            if (this.pool) {
                const old = this.buffer;
                this.buffer = this.pool.take(size);
                this.pool.retireRegion(old);
                if (zero)
                    this.buffer.fill(0, 0, size);
            }
            else {
                // frame-loop-ignore: grows only when a bitmap is larger than all earlier ones
                this.buffer = new Uint8Array(size);
            }
        }
        else if (zero) {
            this.buffer.fill(0, 0, size);
        }
        this.w = w;
        this.h = h;
        this.stride = stride;
        return true;
    }
    /**
     * Sets the size like `ensure` but allocates nothing, for a bitmap whose pixels are made later.
     * @returns false when the size does not fit in an int, like ass_alloc_bitmap
     * @frameLoop
     */
    setSize(w, h) {
        const align = this.align;
        const stride = Math.ceil(w / align) * align;
        if (stride > (INT_MAX - align) / Math.max(h, 1))
            return false;
        this.w = w;
        this.h = h;
        this.stride = stride;
        return true;
    }
    /** Allocates the buffer for the size set by `setSize`. Contents are not cleared. @frameLoop */
    allocate() {
        const size = this.stride * this.h;
        if (size <= this.buffer.length)
            return;
        const old = this.buffer;
        // frame-loop-ignore: grows only when a bitmap is larger than all earlier ones
        this.buffer = this.pool ? this.pool.take(size) : new Uint8Array(size);
        this.pool?.retireRegion(old);
    }
    /** @frameLoop */
    copyFrom(src) {
        if (src.w === 0 && src.h === 0) {
            this.left = 0;
            this.top = 0;
            this.w = 0;
            this.h = 0;
            this.stride = 0;
            return true;
        }
        if (!this.ensure(src.w, src.h, false))
            return false;
        this.left = src.left;
        this.top = src.top;
        const size = src.stride * src.h;
        // frame-loop-ignore: one view per copy, which then runs at memcpy speed
        this.buffer.set(src.buffer.subarray(0, size));
        return true;
    }
}
