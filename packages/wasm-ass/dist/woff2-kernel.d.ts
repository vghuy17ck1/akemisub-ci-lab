export declare class WasmAssWoff2Kernel {
    private readonly module;
    private exports;
    private failed;
    private decoding;
    private chain;
    constructor(module: WebAssembly.Module);
    /** Bytes the memory of the instance holds now, 0 before the first use. */
    get memoryBytes(): number;
    brotli(compressed: Uint8Array, out: Uint8Array, dictionary: () => Promise<Uint8Array>, pause: () => Promise<void>, pauseMs: number): Promise<boolean>;
    glyf(table: Uint8Array, locaLength: number, glyfLength: number): {
        glyf: Uint8Array;
        offsets: Uint32Array;
        xMins: Int16Array;
        numGlyphs: number;
        indexFormat: number;
    } | null;
    release(): void;
    private decode;
    private open;
}
