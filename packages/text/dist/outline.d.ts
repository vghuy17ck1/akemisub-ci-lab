/** Point tags, the values of FreeType's FT_CURVE_TAG_*. */
export declare const TAG_CONIC = 0;
export declare const TAG_ON = 1;
export declare const TAG_CUBIC = 2;
export declare class GlyphOutline {
    x: Int32Array;
    y: Int32Array;
    tags: Uint8Array;
    /** Index of the last point of each contour. */
    contourEnds: Int32Array;
    pointCount: number;
    contourCount: number;
    constructor(points?: number, contours?: number);
    reset(): void;
    /** Makes room for `points` more points and `contours` more contours. */
    reserve(points: number, contours: number): void;
    push(x: number, y: number, tag: number): void;
    endContour(): void;
}
