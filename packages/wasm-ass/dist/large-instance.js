// A second instance of the module for the few bitmaps that are above the limits of the first one.
// Its memory can grow, so it takes no room from the scratch and does not move the mask region.
import { WasmAssBlurKernel } from './blur-kernel.js';
import { WasmAssFillKernel } from './fill-kernel.js';
export class LargeInstance {
    module;
    lines;
    exports = null;
    failed = false;
    fills = new Map();
    blur = null;
    constructor(module, lines) {
        this.lines = lines;
        this.module = module;
    }
    /** Bytes its memory holds now, 0 before the first use. */
    get memoryBytes() {
        return this.exports?.['memory']?.buffer.byteLength ?? 0;
    }
    /** The scan conversion, ready for one bitmap. Null when there is no second instance. */
    fillKernel(tileOrder) {
        const exports = this.begin();
        if (!exports)
            return null;
        let fill = this.fills.get(tileOrder);
        if (!fill) {
            const memory = exports['memory'];
            fill = new WasmAssFillKernel(memory, exports, tileOrder, this.lines);
            this.fills.set(tileOrder, fill);
        }
        return fill;
    }
    /** The blur, ready for one bitmap. Null when there is no second instance. */
    blurKernel() {
        const exports = this.begin();
        if (!exports)
            return null;
        this.blur ??= new WasmAssBlurKernel(exports['memory'], exports);
        return this.blur;
    }
    begin() {
        if (!this.exports && !this.failed) {
            try {
                this.exports = new WebAssembly.Instance(this.module).exports;
            }
            catch {
                this.failed = true; // no memory for it, so TypeScript draws the large bitmaps
            }
        }
        const begin = this.exports?.['wasm_ass_begin_large'];
        if (typeof begin !== 'function')
            return null;
        begin();
        return this.exports;
    }
}
