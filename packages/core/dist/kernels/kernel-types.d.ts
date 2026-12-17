import type { Woff2Kernel } from '@akemisub/text';
import type { AssOutline, AssRect } from '../geometry/outline.js';
import type { BlurMethod } from '../raster/blur.js';
/** The module bytes the page passes, one build per feature level. */
export interface KernelBytes {
    /** Must equal the version the kernel module was built for. */
    readonly abiVersion: number;
    /** Built with simd128. */
    readonly simd: Uint8Array;
    /** Built without simd128. */
    readonly scalar: Uint8Array;
}
/** The kernels the page enables, like `wasmAssSource()` of `@akemisub/wasm-ass`. */
export interface KernelSource {
    /** URL of a module that exports `createKernels(bytes)`. A package name is not accepted. */
    readonly module: string | URL;
    readonly bytes: KernelBytes;
}
/** What a worker gets: the module as an absolute URL. */
export interface WorkerKernelInit {
    readonly module: string;
    readonly bytes: KernelBytes;
}
/** Groups of kernels that fall back to TypeScript together. */
export type KernelGroup = 'fill' | 'blur' | 'mask' | 'lines' | 'drawing' | 'stroke' | 'woff2';
export type KernelVariant = 'simd' | 'scalar' | 'none';
/** The segments of a rasterizer, like `SegmentBuffer`: c, and 8 ints per segment of `v`. */
export interface SegmentSource {
    readonly c: Float64Array;
    readonly v: Int32Array;
}
/** Results of `FillKernel.setOutline`. */
export declare const LINES_OK = 0;
/** The outline is malformed, like a false from `Rasterizer.setOutline`. */
export declare const LINES_BAD = 1;
/** The kernel cannot take it (too many lines, a coordinate too large): TypeScript does it. */
export declare const LINES_LIMIT = 2;
/**
 * The scan conversion of the rasterizer (`Rasterizer.fill`) in WebAssembly: it takes the lines of a
 * bitmap, splits them into tiles and draws every tile in the kernel memory. With `lines` it also
 * makes the lines of an outline itself and keeps them, in the layout of the kernel.
 */
export interface FillKernel {
    /** True when the kernel makes lines: `setOutline` and the members after it work. */
    readonly lines: boolean;
    /**
     * `Rasterizer.setOutline` in the kernel. A LINES_LIMIT leaves nothing usable: the caller makes
     * the lines in TypeScript.
     * @frameLoop
     */
    setOutline(path: AssOutline, extra: boolean, outlineError: number): number;
    /**
     * Transforms the two outlines with the matrix (nine doubles, perspective when `persp`) and makes
     * their lines, like two `setOutline` calls on the transformed outlines. An outline that leaves the
     * range is left empty. The status is that of `setOutline`.
     * @frameLoop
     */
    shape(src0: AssOutline, src1: AssOutline, m: Float64Array, persp: boolean, outlineError: number): number;
    /** Writes the bounding box of the kernel lines into out. @frameLoop */
    readBox(out: AssRect): void;
    /** Number of lines the kernel holds. */
    readonly count: number;
    /** Lines of the first outline among them. */
    readonly first: number;
    /** Copies the kernel lines out, 40 bytes each. */
    capture(): ArrayBuffer;
    /** Loads lines made by `capture`. False when they do not fit. @frameLoop */
    restore(buffer: ArrayBuffer, count: number, first: number, bbox: AssRect): boolean;
    /**
     * `fill` on the lines the kernel holds. False like `fill`, and the lines are then spoiled. A buf in
     * the kernel memory is drawn in place, and may be partly written on false.
     * @frameLoop
     */
    fillLines(buf: Uint8Array, x0: number, y0: number, width: number, height: number, stride: number): boolean;
    /**
     * Draws the lines into buf like `Rasterizer.fill`. False when the kernel memory cannot hold the
     * bitmap or its lines: buf is then untouched and TypeScript draws it.
     * @frameLoop
     */
    fill(buf: Uint8Array, x0: number, y0: number, width: number, height: number, stride: number, lines: SegmentSource, count: number, first: number, bbox: AssRect): boolean;
}
/**
 * The cascade blur of `GaussianBlur.blur` in WebAssembly: it runs every pass on a mask in the
 * kernel memory.
 */
export interface BlurKernel {
    /**
     * Blurs the w x h mask in `buffer` with the methods of the two axes. Returns the result as rows
     * of outStride bytes (outH rows, valid until the next call), or null when the kernel memory
     * cannot hold it, and TypeScript blurs the mask.
     * @frameLoop
     */
    blur(buffer: Uint8Array, w: number, h: number, stride: number, bx: BlurMethod, by: BlurMethod, outStride: number, outH: number): Uint8Array | null;
    /**
     * The same from `input` into `output`, when both are blocks of the kernel memory and `output`
     * holds outStride x outH bytes. False when they are not or the blur does not fit, and `output`
     * is then untouched.
     * @frameLoop
     */
    blurTo(input: Uint8Array, w: number, h: number, stride: number, bx: BlurMethod, by: BlurMethod, output: Uint8Array, outStride: number, outH: number): boolean;
}
/** The mask operations of `CompositeBuilder.combine` and `BitmapFilter.shiftBitmap`, as kernels. */
export interface MaskKernel {
    /**
     * Starts an empty destination mask of dstStride x dstH in the kernel memory, for sources of up
     * to srcMax bytes. False when it does not fit, and TypeScript combines the masks.
     * @frameLoop
     */
    begin(dstStride: number, dstH: number, srcMax: number): boolean;
    /** Adds a w x h source with saturation into the destination at (x, y). @frameLoop */
    add(src: Uint8Array, srcStride: number, w: number, h: number, x: number, y: number): void;
    /** Copies the destination to dst. @frameLoop */
    finish(dst: Uint8Array): void;
    /**
     * `BitmapFilter.shiftBitmap` on buf in place. False when it does not fit, and buf is untouched.
     * @frameLoop
     */
    shift(buf: Uint8Array, w: number, h: number, stride: number, shiftX: number, shiftY: number): boolean;
    /** True when buf is a block of the kernel memory. @frameLoop */
    holds?(buf: Uint8Array): boolean;
    /**
     * A copy of src shifted into dst, when both are blocks of the kernel memory. False otherwise,
     * and dst is untouched. @frameLoop
     */
    shiftTo?(dst: Uint8Array, src: Uint8Array, w: number, h: number, stride: number, shiftX: number, shiftY: number): boolean;
    /**
     * Adds a w x h source into dst at (x, y) with saturation, when both are blocks of the kernel
     * memory. False otherwise, and dst is untouched. @frameLoop
     */
    addTo?(dst: Uint8Array, dstStride: number, x: number, y: number, src: Uint8Array, srcStride: number, w: number, h: number): boolean;
    /**
     * `fix_outline` of libass in place: o = o > g ? o - (g >> 1) : 0 over a w x h window of each,
     * when both are blocks of the kernel memory. False otherwise, and o is untouched. @frameLoop
     */
    fixOutlineTo?(g: Uint8Array, gOffset: number, gStride: number, o: Uint8Array, oOffset: number, oStride: number, w: number, h: number): boolean;
    /**
     * `mul_bitmaps` of libass: dst = (src * clip + 255) >> 8 over a w x h window, the windows start
     * at srcOffset and clipOffset. False when it does not fit, and TypeScript does it.
     * @frameLoop
     */
    mulClip?(dst: Uint8Array, dstStride: number, src: Uint8Array, srcOffset: number, srcStride: number, clip: Uint8Array, clipOffset: number, clipStride: number, w: number, h: number): boolean;
    /**
     * `imul_bitmaps` of libass in place: buf = (buf * (255 - clip) + 255) >> 8 over a w x h window
     * from bufOffset. False when it does not fit, and buf is untouched. @frameLoop
     */
    imulClip?(buf: Uint8Array, bufOffset: number, bufStride: number, clip: Uint8Array, clipOffset: number, clipStride: number, w: number, h: number): boolean;
}
/** `ass_drawing_parse` of libass as `parseAssDrawing` runs it, as a kernel. */
export interface DrawingKernel {
    /**
     * Parses a drawing: 1 when it parsed, 0 when it failed as `parseAssDrawing` does, -1 when
     * TypeScript has to parse it. After 0 or 1 the counts and `cbox` hold the result, and
     * `copyOutline` must follow. @frameLoop
     */
    parse(text: string): number;
    readonly pointCount: number;
    readonly segmentCount: number;
    /** xMin, yMin, xMax, yMax of the last parse. */
    readonly cbox: Int32Array;
    /** Copies the outline of the last parse into arrays that hold the counts. @frameLoop */
    copyOutline(pointsX: Int32Array, pointsY: Int32Array, segments: Uint8Array): void;
}
/** `ass_outline_stroke` of libass as `OutlineStroker.stroke` runs it, as a kernel. */
export interface StrokeKernel {
    /**
     * Strokes the first `nPoints` and `nSegments` of a path: 1 when it worked, 0 when it failed as
     * `OutlineStroker.stroke` does, -1 when TypeScript has to stroke it. After 1, `counts` holds the
     * points and segments of both outlines and `copyOutlines` must follow.
     */
    stroke(pointsX: Int32Array, pointsY: Int32Array, segments: Uint8Array, nPoints: number, nSegments: number, xBorder: number, yBorder: number, precision: number): number;
    readonly counts: Int32Array;
    /** Copies both outlines of the last stroke into arrays that hold the counts. */
    copyOutlines(x0: Int32Array, y0: Int32Array, s0: Uint8Array, x1: Int32Array, y1: Int32Array, s1: Uint8Array): void;
}
/** Kernel memory set aside for mask buffers. The memory does not grow after this. */
export interface KernelRegion {
    readonly memory: {
        readonly buffer: ArrayBuffer;
    };
    /** Byte offset of the region in the memory. */
    readonly base: number;
    /** Bytes the module could set aside, at most the bytes asked for. */
    readonly size: number;
}
/** What `createKernels` returns. A kernel module may add members for its own use. */
export interface KernelHandle {
    readonly variant: KernelVariant;
    /** Why each better choice was not used, like `simd: CompileError: ...`. */
    readonly fallbacks: readonly string[];
    /** True for a group that runs in WebAssembly, false for one in TypeScript. */
    readonly groups: Readonly<Record<KernelGroup, boolean>>;
    /** Scan conversion for 16 (4) or 32 (5) pixel tiles, null when the `fill` group is in TypeScript. */
    fillKernel?(tileOrder: 4 | 5): FillKernel | null;
    /** The Gaussian blur, null when the `blur` group is in TypeScript. */
    blurKernel?(): BlurKernel | null;
    /** Mask add and shift, null when the `mask` group is in TypeScript. */
    maskKernel?(): MaskKernel | null;
    /** The drawing parser, null when the `drawing` group is in TypeScript. */
    drawingKernel?(): DrawingKernel | null;
    /** The outline stroker, null when the `stroke` group is in TypeScript. */
    strokeKernel?(): StrokeKernel | null;
    /** The WOFF2 decoder, null when the `woff2` group is in TypeScript. */
    woff2Kernel?(): Woff2Kernel | null;
    /** Sets aside up to `bytes` of the kernel memory for mask buffers. Null when it cannot, or is not offered. */
    reserveRegion?(bytes: number): KernelRegion | null;
}
/** The state of the kernels in one worker, for `EngineStats`. */
export interface KernelReport {
    readonly thread: 'layout' | 'raster';
    /** Position among the raster workers, 0 for the layout worker. */
    readonly index: number;
    readonly variant: KernelVariant;
    readonly fallbacks: readonly string[];
    readonly groups: Readonly<Record<KernelGroup, boolean>>;
}
