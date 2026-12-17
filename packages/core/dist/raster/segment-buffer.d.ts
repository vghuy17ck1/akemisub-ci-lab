export declare const SEG_DN = 1;
export declare const SEG_UL_DR = 2;
export declare const SEG_EXACT_LEFT = 4;
export declare const SEG_EXACT_RIGHT = 8;
export declare const SEG_EXACT_TOP = 16;
export declare const SEG_EXACT_BOTTOM = 32;
export declare const SEG_INTS = 8;
export declare const SEG_A = 0;
export declare const SEG_B = 1;
export declare const SEG_SCALE = 2;
export declare const SEG_FLAGS = 3;
export declare const SEG_XMIN = 4;
export declare const SEG_XMAX = 5;
export declare const SEG_YMIN = 6;
export declare const SEG_YMAX = 7;
export declare class SegmentBuffer {
    capacity: number;
    c: Float64Array;
    v: Int32Array;
    constructor(capacity?: number);
    /**
     * Grows to at least `count` segments and keeps the contents.
     * @frameLoop
     */
    ensure(count: number): void;
    /** @frameLoop */
    copyFrom(index: number, src: SegmentBuffer, srcIndex: number): void;
}
