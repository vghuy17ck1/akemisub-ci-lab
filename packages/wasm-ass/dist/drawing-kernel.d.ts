export declare class WasmAssDrawingKernel {
    private readonly memory;
    private bytes;
    private ints;
    private readonly encoder;
    private readonly inputCall;
    private readonly parseCall;
    private readonly doneCall;
    private readonly result;
    pointCount: number;
    segmentCount: number;
    /** xMin, yMin, xMax, yMax of the last parse. */
    readonly cbox: Int32Array<ArrayBuffer>;
    constructor(memory: WebAssembly.Memory, exports: WebAssembly.Exports);
    /**
     * Parses `text` like `parseAssDrawing`: 1 when it parsed, 0 when it failed, -1 when TypeScript
     * has to parse it. The outline stays readable through `copyOutline` until the next call.
     */
    parse(text: string): number;
    /** Copies the outline of the last parse, then releases its scratch. */
    copyOutline(pointsX: Int32Array, pointsY: Int32Array, segments: Uint8Array): void;
    private views;
}
