import { WasmAssBlurKernel } from './blur-kernel.js';
import { WasmAssFillKernel } from './fill-kernel.js';
export declare class LargeInstance {
    private readonly module;
    private readonly lines;
    private exports;
    private failed;
    private readonly fills;
    private blur;
    constructor(module: WebAssembly.Module, lines: boolean);
    /** Bytes its memory holds now, 0 before the first use. */
    get memoryBytes(): number;
    /** The scan conversion, ready for one bitmap. Null when there is no second instance. */
    fillKernel(tileOrder: 4 | 5): WasmAssFillKernel | null;
    /** The blur, ready for one bitmap. Null when there is no second instance. */
    blurKernel(): WasmAssBlurKernel | null;
    private begin;
}
