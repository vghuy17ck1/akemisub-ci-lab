import type { BufferPool } from './buffer-pool.js';
/** Port of the Bitmap struct and ass_alloc_bitmap / ass_copy_bitmap in ass_bitmap.c. */
export declare class Bitmap {
    /** The mask of a composite that cannot have one. Shared, so it is not written. */
    static readonly NONE: Bitmap;
    /** Unique per finished mask that is kept, 0 otherwise. Lets a GPU backend keep the upload. */
    id: number;
    left: number;
    top: number;
    w: number;
    h: number;
    stride: number;
    buffer: Uint8Array<ArrayBuffer>;
    private readonly align;
    private readonly pool;
    /**
     * alignOrder is the row alignment as a power of two (4 for libass' C engine). With a pool, a
     * buffer that has to grow comes from it, and `allocate` leaves old bytes in it.
     */
    constructor(alignOrder?: number, pool?: BufferPool | null);
    /** False for a size that ass_alloc_bitmap refuses. @frameLoop */
    static fits(w: number, h: number, align?: number): boolean;
    /** The row stride of a bitmap w pixels wide. @frameLoop */
    strideFor(w: number): number;
    /**
     * Sizes the bitmap to w x h and grows the buffer only when it is too small.
     * @returns false when the size does not fit in an int, like ass_alloc_bitmap
     * @frameLoop
     */
    ensure(w: number, h: number, zero: boolean): boolean;
    /**
     * Sets the size like `ensure` but allocates nothing, for a bitmap whose pixels are made later.
     * @returns false when the size does not fit in an int, like ass_alloc_bitmap
     * @frameLoop
     */
    setSize(w: number, h: number): boolean;
    /** Allocates the buffer for the size set by `setSize`. Contents are not cleared. @frameLoop */
    allocate(): void;
    /** @frameLoop */
    copyFrom(src: Bitmap): boolean;
}
