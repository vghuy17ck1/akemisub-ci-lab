/** One axis of the blur: the pass count and the tap weights find_best_method chose. */
export interface WasmAssBlurMethod {
    readonly level: number;
    readonly radius: number;
    readonly coeff: Int16Array;
}
/** Gives a kernel with higher limits for one mask, or null. */
export type LargeBlur = () => WasmAssBlurKernel | null;
export declare class WasmAssBlurKernel {
    private readonly memory;
    private readonly large;
    private readonly params;
    private readonly input;
    private readonly run;
    private readonly runTo;
    /** Masks blurred from one block of the module memory into another. */
    inPlace: number;
    private bytes;
    private ints;
    private shorts;
    constructor(memory: WebAssembly.Memory, exports: WebAssembly.Exports, large?: LargeBlur | null);
    /**
     * Blurs the w x h mask in `buffer` and returns the result, outStride x outH bytes in the module
     * memory (valid until the next call), or null when the module cannot hold it.
     */
    blur(buffer: Uint8Array, w: number, h: number, stride: number, bx: WasmAssBlurMethod, by: WasmAssBlurMethod, outStride: number, outH: number): Uint8Array | null;
    private blurOwn;
    /**
     * Blurs `input` into `output` when both are blocks of the module memory and `output` holds
     * outStride x outH bytes. False otherwise, with `output` untouched.
     */
    blurTo(input: Uint8Array, w: number, h: number, stride: number, bx: WasmAssBlurMethod, by: WasmAssBlurMethod, output: Uint8Array, outStride: number, outH: number): boolean;
    private setMethod;
    private refreshViews;
}
