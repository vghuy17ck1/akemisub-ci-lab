import type { BlurKernel, MaskKernel } from '../kernels/kernel-types.js';
import { Bitmap } from './bitmap.js';
import type { CompositeEntry, CpuMasks } from './composite-cache.js';
/** Anything that has a glyph bitmap, like a `BitmapEntry`. */
export interface GlyphBitmap {
    readonly bitmap: Bitmap;
}
/** The refs of a run: glyph bitmaps and where they sit. `BitmapRefList` fits. */
export interface BuildRefs {
    readonly bm: readonly (GlyphBitmap | null)[];
    readonly bmO: readonly (GlyphBitmap | null)[];
    readonly posX: Int32Array;
    readonly posY: Int32Array;
    readonly posOX: Int32Array;
    readonly posOY: Int32Array;
}
export declare class CompositeBuilder {
    private static readonly EMPTY;
    private readonly filter;
    private readonly gaussian;
    private readonly growth;
    private mask;
    private blurR2x;
    private blurR2y;
    setBlurKernel(kernel: BlurKernel | null): void;
    setMaskKernel(kernel: MaskKernel | null): void;
    /** @frameLoop */
    build(e: CompositeEntry, refs: BuildRefs, start: number, count: number): void;
    /**
     * The filter chain of ass_composite_construct on masks that were just combined: blur and e,
     * fix_outline, the shadow copy and its shift. Row padding of the masks must be zero.
     * @frameLoop
     */
    private applyFilters;
    /**
     * Sets the size, origin and stride of the filtered masks of a GPU composite from its combined
     * masks, the same values `applyFilters` gives the pixels. No pixels are made.
     * @frameLoop
     */
    setFilteredGeometry(e: CompositeEntry): void;
    /**
     * The CPU filters on copies of the combined masks of a GPU composite, for a vector clip, a
     * test or a device that has no GPU filters. Kept on the entry.
     * @frameLoop
     */
    cpuMasks(e: CompositeEntry): CpuMasks;
    /** @frameLoop */
    private copyGeometry;
    /** Copies size and origin like `Bitmap.copyFrom` does, but not the pixels. @frameLoop */
    private static copySize;
    /**
     * With `blurSingle`, a run of one glyph is blurred into `dst` and the result is true.
     * @frameLoop
     */
    private combine;
    /** @frameLoop */
    private static addBitmap;
    /** ass_be_padding @frameLoop */
    static bePadding(be: number): number;
}
