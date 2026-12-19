import type { BlurKernel, MaskKernel } from '../kernels/kernel-types.js';
import { Bitmap } from './bitmap.js';
import type { BitmapCache, BitmapEntry } from './bitmap-cache.js';
import type { BufferPool } from './buffer-pool.js';
import { type CacheEntry } from './lru.js';
import type { Rasterizer } from './rasterizer.js';
/** libass BitmapRef list. Each combined run owns a contiguous slice. */
export declare class BitmapRefList {
    length: number;
    bm: (BitmapEntry | null)[];
    bmO: (BitmapEntry | null)[];
    posX: Int32Array;
    posY: Int32Array;
    posOX: Int32Array;
    posOY: Int32Array;
    /** @frameLoop */
    add(bm: BitmapEntry | null, bmO: BitmapEntry | null, x: number, y: number, ox: number, oy: number): void;
    private grow;
    private static growI32;
}
/** libass FilterDesc. */
export declare class FilterDesc {
    flags: number;
    be: number;
    blurX: number;
    blurY: number;
    shadowX: number;
    shadowY: number;
}
/** Filtered masks with pixels. */
export interface CpuMasks {
    bm: Bitmap;
    bmO: Bitmap;
    bmS: Bitmap;
}
export declare class CompositeEntry implements CacheEntry {
    lruPrev: CacheEntry | null;
    lruNext: CacheEntry | null;
    nextInBucket: CacheEntry | null;
    sizeBytes: number;
    evicted: boolean;
    readonly hash: number;
    readonly flags: number;
    readonly be: number;
    readonly blurX: number;
    readonly blurY: number;
    readonly shadowX: number;
    readonly shadowY: number;
    /** Per ref: bitmap id, border bitmap id (0 for none), pos and pos_o. */
    readonly refs: Int32Array;
    /**
     * Fill, border and shadow masks after filtering; empty (w = 0) when the run has none. In a
     * composite with `FILTER_GPU` they are the combined masks before any filter, and `bmS` is empty.
     */
    readonly bm: Bitmap;
    readonly bmO: Bitmap;
    readonly bmS: Bitmap;
    /** True when the GPU makes the filtered masks, see `FILTER_GPU`. */
    readonly gpu: boolean;
    /**
     * The masks the image list draws: the filtered fill, border and shadow. For a CPU composite
     * these are `bm`, `bmO` and `bmS`. For a GPU composite they hold size, origin and a mask id but
     * no pixels, since the GPU makes them.
     */
    readonly fbm: Bitmap;
    readonly fbmO: Bitmap;
    readonly fbmS: Bitmap;
    /** Pixels of the filtered masks made on the CPU on demand, for a GPU composite. */
    cpuMasks: CpuMasks | null;
    /** The batch of a GPU batcher that `uploadLast` belongs to. Set by the batcher. */
    uploadBatch: number;
    uploadLast: number;
    /** The glyph bitmaps still to combine, while the entry waits for `CompositeCache.resolve`. */
    pending: BitmapRefList | null;
    constructor(hash: number, f: FilterDesc, refs: Int32Array, pool?: BufferPool | null);
    private static lastMaskId;
    private static hasBorder;
    /** An id for a mask that no other mask shares. @frameLoop */
    static newMaskId(): number;
}
export declare class CompositeCache {
    private readonly table;
    maxBytes: number;
    /** Make entries in `resolve` instead of in `get`, so a frame can look up everything first. */
    deferred: boolean;
    /** Glyph pixels of the composites `get` built on the spot, since creation. */
    missArea: number;
    private readonly waiting;
    private static readonly MAX_FREE_LISTS;
    private readonly freeLists;
    private freeCount;
    private readonly builder;
    hits: number;
    misses: number;
    private readonly pool;
    constructor(maxBytes?: number, pool?: BufferPool | null);
    setBlurKernel(kernel: BlurKernel | null): void;
    setMaskKernel(kernel: MaskKernel | null): void;
    get totalBytes(): number;
    /**
     * ass_cache_get on the composite cache for refs [start, start + count).
     *
     * @frameLoop
     */
    get(f: FilterDesc, refs: BitmapRefList, start: number, count: number): CompositeEntry;
    /** Entries `get` deferred that still have no masks, in lookup order. */
    get waitingEntries(): readonly CompositeEntry[];
    /** The filtered masks of a GPU composite with pixels, made on the CPU on first use. */
    cpuMasks(e: CompositeEntry): CpuMasks;
    /** Stores masks made elsewhere (a raster worker) for a deferred entry. @frameLoop */
    settle(e: CompositeEntry): void;
    /**
     * Makes the entries `get` deferred, in the order they were looked up. Glyph bitmaps that still
     * have no pixels are filled first.
     *
     * @frameLoop
     */
    resolve(bitmaps: BitmapCache, rst: Rasterizer): void;
    /** Lets go of the bitmaps and keeps the arrays for another miss. @frameLoop */
    private release;
    /** @frameLoop */
    private finish;
    /** @frameLoop */
    private measure;
    /** Marks an entry as just used, like a lookup hit. @frameLoop */
    touch(e: CompositeEntry): void;
    /** @frameLoop */
    cut(): void;
    clear(): void;
    /** @frameLoop */
    private static matches;
    /** @frameLoop */
    private static hashKey;
}
