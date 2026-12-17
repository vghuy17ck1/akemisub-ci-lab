/** Rasterizer segments: c, and 8 ints each (a, b, scale, flags, xMin, xMax, yMin, yMax). */
export interface WasmAssSegments {
    readonly c: Float64Array;
    readonly v: Int32Array;
}
/** The bounding box of the segments, in 1/64 px. */
export interface WasmAssBox {
    xMin: number;
    yMin: number;
    xMax: number;
    yMax: number;
}
/** An outline as `AssOutline` holds it. */
export interface WasmAssOutline {
    readonly pointsX: Int32Array;
    readonly pointsY: Int32Array;
    readonly segments: Uint8Array;
    readonly nPoints: number;
    readonly nSegments: number;
}
/** Gives a kernel with higher limits for one bitmap, or null. */
export type LargeFill = () => WasmAssFillKernel | null;
/** The scan conversion for one tile size. */
export declare class WasmAssFillKernel {
    readonly lines: boolean;
    /** Bitmaps drawn straight into a block of the module memory. */
    inPlace: number;
    private readonly memory;
    private readonly large;
    private using;
    private path0;
    private readonly rst;
    private readonly load;
    private readonly fillCall;
    private readonly fillToCall;
    private readonly outlineInput;
    private readonly setOutlineCall;
    private readonly shapeInput;
    private readonly shapeCall;
    private readonly countCall;
    private readonly firstCall;
    private readonly linesCall;
    private readonly boxPtr;
    private doubles;
    private ints;
    private bytes;
    constructor(memory: WebAssembly.Memory, exports: WebAssembly.Exports, tileOrder: 4 | 5, lines: boolean, large?: LargeFill | null);
    get count(): number;
    get first(): number;
    setOutline(path: WasmAssOutline, extra: boolean, outlineError: number): number;
    private setOutlineOwn;
    shape(src0: WasmAssOutline, src1: WasmAssOutline, m: Float64Array, persp: boolean, outlineError: number): number;
    private static head;
    private shapeOwn;
    readBox(out: WasmAssBox): void;
    capture(): ArrayBuffer;
    restore(buffer: ArrayBuffer, count: number, first: number, bbox: WasmAssBox): boolean;
    private restoreOwn;
    fillLines(buf: Uint8Array, x0: number, y0: number, width: number, height: number, stride: number): boolean;
    private fillLinesOwn;
    fill(buf: Uint8Array, x0: number, y0: number, width: number, height: number, stride: number, lines: WasmAssSegments, count: number, first: number, bbox: WasmAssBox): boolean;
    private fillOwn;
    private refresh;
}
