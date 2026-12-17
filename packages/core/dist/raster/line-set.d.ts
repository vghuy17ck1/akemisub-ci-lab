export declare class LineSet {
    readonly kind: "segments";
    readonly count: number;
    /** Lines from the first outline; the rest come from the second (the border). */
    readonly first: number;
    readonly bboxXMin: number;
    readonly bboxYMin: number;
    readonly bboxXMax: number;
    readonly bboxYMax: number;
    readonly c: Float64Array;
    /** `SEG_INTS` ints per line, as `SegmentBuffer.v` holds them. */
    readonly v: Int32Array;
    constructor(count: number, first: number, bbox: readonly [number, number, number, number], c: Float64Array, v: Int32Array);
    /** Bytes held by the arrays. */
    get byteLength(): number;
}
/**
 * The same lines as a kernel holds them: `count` structs of 40 bytes (c as two ints, a, b, scale,
 * flags, xMin, xMax, yMin, yMax). Made on threads with kernels, one buffer instead of nine arrays.
 * A thread without kernels unpacks it.
 */
export declare class PackedLineSet {
    readonly kind: "packed";
    readonly count: number;
    readonly first: number;
    readonly bboxXMin: number;
    readonly bboxYMin: number;
    readonly bboxXMax: number;
    readonly bboxYMax: number;
    readonly buffer: ArrayBuffer;
    constructor(count: number, first: number, bbox: readonly [number, number, number, number], buffer: ArrayBuffer);
    /** Bytes held by the buffer. */
    get byteLength(): number;
}
export type Lines = LineSet | PackedLineSet;
