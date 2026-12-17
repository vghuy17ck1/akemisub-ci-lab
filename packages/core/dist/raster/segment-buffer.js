export const SEG_DN = 1;
export const SEG_UL_DR = 2;
export const SEG_EXACT_LEFT = 4;
export const SEG_EXACT_RIGHT = 8;
export const SEG_EXACT_TOP = 16;
export const SEG_EXACT_BOTTOM = 32;
// Segments as in `struct segment` of ass_rasterizer.h. c holds an int64 below 2^53, the other
// fields sit in one record of SEG_INTS ints per segment, so copying a segment touches two arrays.
export const SEG_INTS = 8;
export const SEG_A = 0;
export const SEG_B = 1;
export const SEG_SCALE = 2;
export const SEG_FLAGS = 3;
export const SEG_XMIN = 4;
export const SEG_XMAX = 5;
export const SEG_YMIN = 6;
export const SEG_YMAX = 7;
export class SegmentBuffer {
    capacity;
    c;
    v;
    constructor(capacity = 64) {
        this.capacity = capacity;
        this.c = new Float64Array(capacity);
        this.v = new Int32Array(capacity * SEG_INTS);
    }
    /**
     * Grows to at least `count` segments and keeps the contents.
     * @frameLoop
     */
    ensure(count) {
        if (count <= this.capacity)
            return;
        let capacity = this.capacity * 2;
        while (capacity < count)
            capacity *= 2;
        // frame-loop-ignore: grows only when the segment count exceeds all earlier frames
        const next = new SegmentBuffer(capacity);
        next.c.set(this.c);
        next.v.set(this.v);
        this.capacity = capacity;
        this.c = next.c;
        this.v = next.v;
    }
    /** @frameLoop */
    copyFrom(index, src, srcIndex) {
        this.c[index] = src.c[srcIndex];
        const to = this.v;
        const from = src.v;
        let o = index * SEG_INTS;
        let f = srcIndex * SEG_INTS;
        to[o++] = from[f++];
        to[o++] = from[f++];
        to[o++] = from[f++];
        to[o++] = from[f++];
        to[o++] = from[f++];
        to[o++] = from[f++];
        to[o++] = from[f++];
        to[o] = from[f];
    }
}
