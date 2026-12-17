import { type GlyphOutline } from '@akemisub/text';
export declare const OUTLINE_LINE_SEGMENT = 1;
export declare const OUTLINE_QUADRATIC_SPLINE = 2;
export declare const OUTLINE_CUBIC_SPLINE = 3;
export declare const OUTLINE_CONTOUR_END = 4;
export declare const OUTLINE_COUNT_MASK = 3;
export declare const OUTLINE_MAX: number;
export declare const STROKER_PRECISION = 16;
export interface AssRect {
    xMin: number;
    yMin: number;
    xMax: number;
    yMax: number;
}
/** @frameLoop */
export declare function resetRect(r: AssRect): void;
/** @frameLoop */
export declare function zeroRect(r: AssRect): void;
/** @frameLoop */
export declare function isEmptyRect(r: AssRect): boolean;
export declare class AssOutline {
    pointsX: Int32Array;
    pointsY: Int32Array;
    segments: Uint8Array;
    nPoints: number;
    nSegments: number;
    constructor(initialPoints?: number, initialSegments?: number);
    /** @frameLoop */
    clear(): void;
    ensure(points: number, segments: number): void;
    /** Replaces the arrays with zeroed ones of exactly this size. The points and segments are lost. */
    allocateExact(points: number, segments: number): void;
    /** @frameLoop */
    hasCapacity(points: number, segments: number): boolean;
    /** @frameLoop */
    pushPoint(x: number, y: number): boolean;
    /** @frameLoop */
    pushSegment(seg: number): boolean;
    /** @frameLoop */
    addRect(x0: number, y0: number, x1: number, y1: number): boolean;
    /** @frameLoop */
    updateCbox(cbox: AssRect): void;
    /** @frameLoop */
    rotate90(offsX: number, offsY: number): boolean;
    /** @frameLoop */
    scalePow2From(src: AssOutline, scaleOrdX: number, scaleOrdY: number): boolean;
    /** @frameLoop */
    copyFrom(src: AssOutline): boolean;
    clone(): AssOutline;
}
export declare function convertFromGlyphOutline(dst: AssOutline, src: GlyphOutline): boolean;
/** @frameLoop */
export declare function italicizeGlyphOutline(outline: GlyphOutline, isPostScript: boolean): void;
