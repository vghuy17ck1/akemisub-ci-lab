// Loads the kernels in one worker. Meant to be imported by that worker (by URL), not by the page.
// It never throws: a build that cannot be used becomes a reason in `fallbacks`, and the renderer
// keeps running its TypeScript code. At most one module is compiled, so a blocking CSP reports once.
/** Version of the exported kernel signatures. Must equal WASM_ASS_ABI_VERSION in c/wasm_ass.h. */
export const WASM_ASS_ABI_VERSION = 13;
/** Memory kept for the scratch of the kernels behind a reserved region. */
const SCRATCH_BYTES = 32 * 1024 * 1024;
/** The module takes 32-bit sizes, and its memory holds at most 512 MiB. */
const MAX_REGION_BYTES = 1024 * 1024 * 1024;
import { WasmAssBlurKernel } from './blur-kernel.js';
import { WasmAssDrawingKernel } from './drawing-kernel.js';
import { WasmAssFillKernel } from './fill-kernel.js';
import { LargeInstance } from './large-instance.js';
import { WasmAssMaskKernel } from './mask-kernel.js';
import { WasmAssStrokeKernel } from './stroke-kernel.js';
import { WasmAssWoff2Kernel } from './woff2-kernel.js';
// Exports a group needs. A group with no kernels yet stays in TypeScript.
const GROUP_EXPORTS = {
    fill: ['wasm_ass_rasterizer', 'wasm_ass_load', 'wasm_ass_fill', 'wasm_ass_fill_to'],
    blur: ['wasm_ass_blur_params', 'wasm_ass_blur_input', 'wasm_ass_blur', 'wasm_ass_blur_to'],
    mask: [
        'wasm_ass_mask_begin',
        'wasm_ass_mask_add',
        'wasm_ass_mask_reserve',
        'wasm_ass_shift_bitmap',
        'wasm_ass_clip_blend',
        'wasm_ass_fix_outline',
    ],
    lines: [
        'wasm_ass_outline_input',
        'wasm_ass_set_outline',
        'wasm_ass_count',
        'wasm_ass_first',
        'wasm_ass_lines',
        'wasm_ass_bbox',
        'wasm_ass_shape_input',
        'wasm_ass_shape',
    ],
    drawing: [
        'wasm_ass_drawing_input',
        'wasm_ass_drawing_parse',
        'wasm_ass_drawing_result',
        'wasm_ass_drawing_done',
    ],
    stroke: [
        'wasm_ass_stroke_input',
        'wasm_ass_stroke',
        'wasm_ass_stroke_result',
        'wasm_ass_stroke_done',
    ],
    woff2: [
        'wasm_ass_woff2_alloc',
        'wasm_ass_woff2_release',
        'wasm_ass_brotli_begin',
        'wasm_ass_brotli_step',
        'wasm_ass_glyf',
        'wasm_ass_glyf_result',
    ],
};
function describe(error) {
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}
/** The kernels of one worker. `instance` is null when everything runs in TypeScript. */
export class WasmAssKernels {
    variant;
    fallbacks;
    groups;
    instance;
    memory;
    large;
    fills = new Map();
    blur = null;
    mask = null;
    drawing = null;
    stroker = null;
    reserved = false;
    module;
    woff2 = null;
    constructor(variant, fallbacks, instance, module = null) {
        this.variant = variant;
        this.fallbacks = fallbacks;
        this.instance = instance;
        this.memory = instance?.exports['memory'] ?? null;
        const has = (name) => typeof instance?.exports[name] === 'function';
        const wasm = (group) => GROUP_EXPORTS[group].length > 0 && GROUP_EXPORTS[group].every(has);
        this.groups = {
            fill: wasm('fill'),
            blur: wasm('blur'),
            mask: wasm('mask'),
            lines: wasm('lines'),
            drawing: wasm('drawing'),
            stroke: wasm('stroke'),
            woff2: wasm('woff2'),
        };
        this.module = module;
        this.large = module && new LargeInstance(module, this.groups.lines);
    }
    /**
     * Sets aside up to `bytes` of the module memory for mask buffers and makes room for the scratch
     * behind it, so the memory does not grow later. The module gives what its maximum memory allows
     * and the scratch comes first. Null, and nothing changes, when it has no such export, cannot hold
     * even 1 MiB, or a kernel already ran. Call it once, before the first kernel is made.
     */
    reserveRegion(bytes) {
        const { instance, memory } = this;
        const reserve = instance?.exports['wasm_ass_reserve'];
        const sizeOf = instance?.exports['wasm_ass_region_size'];
        if (!memory || typeof reserve !== 'function' || typeof sizeOf !== 'function' || this.reserved) {
            return null;
        }
        this.reserved = true;
        const asked = Math.min(Math.floor(bytes), MAX_REGION_BYTES);
        const base = reserve(asked, SCRATCH_BYTES);
        if (!base)
            return null;
        return { memory, base, size: sizeOf() };
    }
    /** Bytes the module memory holds now, with the one for large bitmaps. 0 without a module. */
    get memoryBytes() {
        return (this.memory?.buffer.byteLength ?? 0) + (this.large?.memoryBytes ?? 0);
    }
    /** Scan conversion for 16 (4) or 32 (5) pixel tiles, or null when the group is in TypeScript. */
    fillKernel(tileOrder) {
        const { instance, memory, large } = this;
        if (!this.groups.fill || !instance || !memory)
            return null;
        let fill = this.fills.get(tileOrder);
        if (!fill) {
            fill = new WasmAssFillKernel(memory, instance.exports, tileOrder, this.groups.lines, large && (() => large.fillKernel(tileOrder)));
            this.fills.set(tileOrder, fill);
        }
        return fill;
    }
    /** The Gaussian blur, or null when the group is in TypeScript. */
    blurKernel() {
        const { instance, memory, large } = this;
        if (!this.groups.blur || !instance || !memory)
            return null;
        this.blur ??= new WasmAssBlurKernel(memory, instance.exports, large && (() => large.blurKernel()));
        return this.blur;
    }
    /** Mask add and shift, or null when the group is in TypeScript. */
    maskKernel() {
        const { instance, memory } = this;
        if (!this.groups.mask || !instance || !memory)
            return null;
        this.mask ??= new WasmAssMaskKernel(memory, instance.exports);
        return this.mask;
    }
    /** The drawing parser, or null when the group is in TypeScript. */
    drawingKernel() {
        const { instance, memory } = this;
        if (!this.groups.drawing || !instance || !memory)
            return null;
        this.drawing ??= new WasmAssDrawingKernel(memory, instance.exports);
        return this.drawing;
    }
    /** The WOFF2 decoder, or null when the group is in TypeScript. It has its own instance. */
    woff2Kernel() {
        if (!this.groups.woff2 || !this.module)
            return null;
        this.woff2 ??= new WasmAssWoff2Kernel(this.module);
        return this.woff2;
    }
    /** The outline stroker, or null when the group is in TypeScript. */
    strokeKernel() {
        const { instance, memory } = this;
        if (!this.groups.stroke || !instance || !memory)
            return null;
        this.stroker ??= new WasmAssStrokeKernel(memory, instance.exports);
        return this.stroker;
    }
}
/** Compiles the best build this worker can use: SIMD, else scalar, else none. */
export async function createKernels(bytes) {
    const fallbacks = [];
    const none = (reason) => new WasmAssKernels('none', [...fallbacks, reason], null);
    if (typeof WebAssembly !== 'object')
        return none('WebAssembly is not available');
    if (bytes.abiVersion !== WASM_ASS_ABI_VERSION) {
        return none(`bytes are for ABI ${bytes.abiVersion}, the loader is ABI ${WASM_ASS_ABI_VERSION}`);
    }
    let variant = 'simd';
    let chosen = bytes.simd;
    if (!WebAssembly.validate(bytes.simd)) {
        fallbacks.push('simd: this engine does not accept simd128');
        variant = 'scalar';
        chosen = bytes.scalar;
    }
    // Validation passed or was skipped, so a compile error here is the environment (a CSP, memory)
    // and the other build would fail the same way. It is not tried, which keeps it to one report.
    try {
        const module = await WebAssembly.compile(chosen);
        const instance = await WebAssembly.instantiate(module);
        const version = instance.exports['wasm_ass_abi_version'];
        if (typeof version !== 'function' || version() !== WASM_ASS_ABI_VERSION) {
            return none(`${variant}: the module does not export ABI ${WASM_ASS_ABI_VERSION}`);
        }
        return new WasmAssKernels(variant, fallbacks, instance, module);
    }
    catch (error) {
        return none(`${variant}: ${describe(error)}`);
    }
}
