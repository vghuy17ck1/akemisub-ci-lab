export declare class WasmAssStrokeKernel {
    private readonly memory;
    private bytes;
    private ints;
    private readonly inputCall;
    private readonly strokeCall;
    private readonly doneCall;
    private readonly result;
    /** Points and segments of the two outlines of the last stroke. */
    readonly counts: Int32Array<ArrayBuffer>;
    constructor(memory: WebAssembly.Memory, exports: WebAssembly.Exports);
    /**
     * Strokes a path like `OutlineStroker.stroke`: 1 when it worked, 0 when it failed, -1 when
     * TypeScript has to stroke it. After 1 the counts hold the result and `copyOutlines` must follow.
     */
    stroke(pointsX: Int32Array, pointsY: Int32Array, segments: Uint8Array, nPoints: number, nSegments: number, xBorder: number, yBorder: number, precision: number): number;
    /** Copies both outlines of the last stroke, then releases its scratch. */
    copyOutlines(x0: Int32Array, y0: Int32Array, s0: Uint8Array, x1: Int32Array, y1: Int32Array, s1: Uint8Array): void;
    private views;
}
