/** Version of the exported kernel signatures. Must equal WASM_ASS_ABI_VERSION in c/wasm_ass.h. */
export declare const WASM_ASS_ABI_VERSION = 13;
/** The module bytes, one build per feature level. */
export interface WasmAssBytes {
    readonly abiVersion: number;
    /** Built with simd128. */
    readonly simd: Uint8Array<ArrayBuffer>;
    /** Built without simd128, for engines that cannot compile the other one. */
    readonly scalar: Uint8Array<ArrayBuffer>;
}
import { WasmAssBlurKernel } from './blur-kernel.js';
import { WasmAssDrawingKernel } from './drawing-kernel.js';
import { WasmAssFillKernel } from './fill-kernel.js';
import { WasmAssMaskKernel } from './mask-kernel.js';
import { WasmAssStrokeKernel } from './stroke-kernel.js';
import { WasmAssWoff2Kernel } from './woff2-kernel.js';
export type WasmAssGroup = 'fill' | 'blur' | 'mask' | 'lines' | 'drawing' | 'stroke' | 'woff2';
/** The kernels of one worker. `instance` is null when everything runs in TypeScript. */
export declare class WasmAssKernels {
    readonly variant: 'simd' | 'scalar' | 'none';
    readonly fallbacks: readonly string[];
    readonly groups: Readonly<Record<WasmAssGroup, boolean>>;
    readonly instance: WebAssembly.Instance | null;
    private readonly memory;
    private readonly large;
    private readonly fills;
    private blur;
    private mask;
    private drawing;
    private stroker;
    private reserved;
    private readonly module;
    private woff2;
    constructor(variant: 'simd' | 'scalar' | 'none', fallbacks: readonly string[], instance: WebAssembly.Instance | null, module?: WebAssembly.Module | null);
    /**
     * Sets aside up to `bytes` of the module memory for mask buffers and makes room for the scratch
     * behind it, so the memory does not grow later. The module gives what its maximum memory allows
     * and the scratch comes first. Null, and nothing changes, when it has no such export, cannot hold
     * even 1 MiB, or a kernel already ran. Call it once, before the first kernel is made.
     */
    reserveRegion(bytes: number): {
        memory: WebAssembly.Memory;
        base: number;
        size: number;
    } | null;
    /** Bytes the module memory holds now, with the one for large bitmaps. 0 without a module. */
    get memoryBytes(): number;
    /** Scan conversion for 16 (4) or 32 (5) pixel tiles, or null when the group is in TypeScript. */
    fillKernel(tileOrder: 4 | 5): WasmAssFillKernel | null;
    /** The Gaussian blur, or null when the group is in TypeScript. */
    blurKernel(): WasmAssBlurKernel | null;
    /** Mask add and shift, or null when the group is in TypeScript. */
    maskKernel(): WasmAssMaskKernel | null;
    /** The drawing parser, or null when the group is in TypeScript. */
    drawingKernel(): WasmAssDrawingKernel | null;
    /** The WOFF2 decoder, or null when the group is in TypeScript. It has its own instance. */
    woff2Kernel(): WasmAssWoff2Kernel | null;
    /** The outline stroker, or null when the group is in TypeScript. */
    strokeKernel(): WasmAssStrokeKernel | null;
}
/** Compiles the best build this worker can use: SIMD, else scalar, else none. */
export declare function createKernels(bytes: WasmAssBytes): Promise<WasmAssKernels>;
