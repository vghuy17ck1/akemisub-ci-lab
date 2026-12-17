// The flattened lines of one bitmap, as `Rasterizer.setOutline` leaves them. Moving a LineSet to
// another thread lets that thread scan convert the bitmap with `Rasterizer.fill`.
export class LineSet {
    // a set loses its class when it is posted, so the two forms are told apart by this field
    kind = 'segments';
    count;
    /** Lines from the first outline; the rest come from the second (the border). */
    first;
    bboxXMin;
    bboxYMin;
    bboxXMax;
    bboxYMax;
    c;
    /** `SEG_INTS` ints per line, as `SegmentBuffer.v` holds them. */
    v;
    constructor(count, first, bbox, c, v) {
        this.count = count;
        this.first = first;
        this.bboxXMin = bbox[0];
        this.bboxYMin = bbox[1];
        this.bboxXMax = bbox[2];
        this.bboxYMax = bbox[3];
        this.c = c;
        this.v = v;
    }
    /** Bytes held by the arrays. */
    get byteLength() {
        return this.c.byteLength + this.v.byteLength;
    }
}
/**
 * The same lines as a kernel holds them: `count` structs of 40 bytes (c as two ints, a, b, scale,
 * flags, xMin, xMax, yMin, yMax). Made on threads with kernels, one buffer instead of nine arrays.
 * A thread without kernels unpacks it.
 */
export class PackedLineSet {
    kind = 'packed';
    count;
    first;
    bboxXMin;
    bboxYMin;
    bboxXMax;
    bboxYMax;
    buffer;
    constructor(count, first, bbox, buffer) {
        this.count = count;
        this.first = first;
        this.bboxXMin = bbox[0];
        this.bboxYMin = bbox[1];
        this.bboxXMax = bbox[2];
        this.bboxYMax = bbox[3];
        this.buffer = buffer;
    }
    /** Bytes held by the buffer. */
    get byteLength() {
        return this.buffer.byteLength;
    }
}
