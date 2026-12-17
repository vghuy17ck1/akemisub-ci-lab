import { AssOutline, type AssRect } from '../geometry/outline.js';
import { type FillKernel } from '../kernels/kernel-types.js';
import { type Lines } from './line-set.js';
/**
 * Port of ass_rasterizer.c. Segment arithmetic stays exact while outline coordinates stay below
 * about 2^21 in 1/64 px, so glyphs up to about 32768 px.
 */
export declare class Rasterizer {
    readonly bbox: AssRect;
    private readonly tileOrder;
    private readonly outlineError;
    private readonly kernels;
    private readonly wasm;
    private readonly lineKernel;
    private readonly kernelOutlines;
    private inKernel;
    private path0;
    private path1;
    private restored;
    private shapeSrc0;
    private shapeSrc1;
    private shapePersp;
    private readonly shapeMatrix;
    private readonly remade0;
    private readonly remade1;
    private readonly lines0;
    private readonly lines1;
    private size0;
    private size1;
    private nFirst;
    private winding0;
    private winding1;
    private out00;
    private out01;
    private out10;
    private out11;
    private windowW;
    private windowH;
    /** tileOrder 4 is 16 px tiles, 5 is 32 px tiles (ASS_FLAG_LARGE_TILES). */
    constructor(tileOrder?: 4 | 5, outlineError?: number, wasm?: FillKernel | null);
    get tileMask(): number;
    /** @frameLoop */
    setOutline(path: AssOutline, extra: boolean): boolean;
    /**
     * Transforms two cached outlines with `m` and makes their lines in the kernel in one call, which
     * is `setOutline` on both transformed outlines. LINES_LIMIT when the kernel cannot do it, and the
     * caller then transforms in TypeScript.
     * @frameLoop
     */
    shape(src0: AssOutline, src1: AssOutline, m: Float64Array, persp: boolean): number;
    /** @frameLoop */
    private remakeLines;
    /** @frameLoop */
    private setOutlineTs;
    /** Lines of the last `setOutline` pair. */
    get lineCount(): number;
    /** Copies the lines of the last `setOutline` pair, so `fill` can run later or elsewhere. */
    captureLines(): Lines;
    /** Loads lines made by `captureLines`, as if `setOutline` had just made them. @frameLoop */
    restoreLines(set: Lines): void;
    /** Reads the lines of a PackedLineSet into lines0, with the same values the kernel holds. @frameLoop */
    private unpack;
    /** @frameLoop */
    fill(buf: Uint8Array, x0: number, y0: number, width: number, height: number, stride: number): void;
    /**
     * Makes one part of the bitmap `fill` would make, with the same bytes. left, top, w and h are
     * whole tiles in that bitmap, buf gets only this part.
     * @frameLoop
     */
    fillWindow(buf: Uint8Array, x0: number, y0: number, width: number, height: number, stride: number, left: number, top: number, w: number, h: number): void;
    /** @frameLoop */
    private place;
    /** @frameLoop */
    private addLine;
    /** @frameLoop */
    private subdivide;
    /** @frameLoop */
    private addQuadratic;
    /** @frameLoop */
    private addCubic;
    /** @frameLoop */
    private moveX;
    /** @frameLoop */
    private moveY;
    /** @frameLoop */
    private splitSegHorz;
    /** @frameLoop */
    private splitSegVert;
    /** @frameLoop */
    private checkLeft;
    /** @frameLoop */
    private checkRight;
    /** @frameLoop */
    private checkTop;
    /** @frameLoop */
    private checkBottom;
    /** @frameLoop */
    private splitHorz;
    /** @frameLoop */
    private splitVert;
    /** @frameLoop */
    private fillFlags;
    /** @frameLoop */
    private fillSolidArea;
    /** @frameLoop */
    private fillHalfplaneArea;
    /** @frameLoop */
    private fillLevel;
    /** @frameLoop */
    private fillWindowLevel;
    /** @frameLoop */
    private setSize;
}
