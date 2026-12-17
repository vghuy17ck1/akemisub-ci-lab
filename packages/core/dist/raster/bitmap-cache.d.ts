import { AssOutline, type AssRect } from '../geometry/outline.js';
import type { CachedOutline } from '../geometry/outline-cache.js';
import { type TransformParams } from '../geometry/transform.js';
import { Bitmap } from './bitmap.js';
import type { BufferPool } from './buffer-pool.js';
import type { Lines } from './line-set.js';
import { type CacheEntry } from './lru.js';
import type { Rasterizer } from './rasterizer.js';
/** What a raster worker needs to make a mask: the cached outlines and the matrix that shapes them. */
export interface MaskSource {
    readonly outline0: AssOutline;
    readonly outline1: AssOutline;
    readonly matrix: Float64Array;
    readonly persp: boolean;
}
export declare class BitmapEntry implements CacheEntry {
    lruPrev: CacheEntry | null;
    lruNext: CacheEntry | null;
    nextInBucket: CacheEntry | null;
    sizeBytes: number;
    evicted: boolean;
    /** Unique for the cache's lifetime, so composite keys can name the bitmap. */
    readonly id: number;
    readonly hash: number;
    readonly outlineId: number;
    readonly subpixelX: number;
    readonly subpixelY: number;
    readonly mx0: number;
    readonly mx1: number;
    readonly my0: number;
    readonly my1: number;
    readonly mz0: number;
    readonly mz1: number;
    /** Empty (w = 0) when the outline gave no pixels. */
    readonly bitmap: Bitmap;
    /** Set while the size is known but the pixels are not made yet (see `BitmapCache.deferFill`). */
    lines: Lines | null;
    /** Set instead of `lines` while a raster worker is to shape and fill the mask from its outline. */
    source: MaskSource | null;
    /** The whole mask, when `bitmap` is only the part of it near the frame, else null. */
    whole: AssRect | null;
    coverX0: number;
    coverY0: number;
    coverX1: number;
    coverY1: number;
    /** First and last nonzero byte of each row of `bitmap` for an entry used as a clip, null before. */
    clipSpans: Int32Array | null;
    constructor(id: number, hash: number, outlineId: number, p: TransformParams, pool?: BufferPool | null);
}
export declare class BitmapCache {
    private static readonly LINE_BYTES;
    private readonly table;
    private readonly m;
    private readonly outline0;
    private readonly outline1;
    private nextId;
    private readonly pool;
    maxBytes: number;
    /** Size new bitmaps and keep their lines, so the pixels are made later, maybe on another thread. */
    deferFill: boolean;
    /** With `deferFill`: a mask of enough outline points waits as its outline, not as its lines. */
    deferOutlines: boolean;
    /** Below this many outline points, making a mask costs less than sending its outline. */
    outlineJobMinPoints: number;
    /** Outline points of the masks made so far, and the time `construct` took. Counters for the pool rules. */
    missPoints: number;
    constructMs: number;
    /** Outline points of the masks that wait as outlines; the renderer sets it to 0 each frame. */
    jobPoints: number;
    /** @internal Masks of more bytes may be made in part. Changed by tests only. */
    partsAbove: number;
    /** Set once an entry holds only a part of its mask. */
    hasParts: boolean;
    private whole;
    private needX0;
    private needY0;
    private needX1;
    private needY1;
    hits: number;
    misses: number;
    constructor(maxBytes?: number, pool?: BufferPool | null);
    get totalBytes(): number;
    /** Lets `get` make only the part of a huge mask inside this rectangle of the screen. @frameLoop */
    needOnly(x0: number, y0: number, x1: number, y1: number): void;
    /** @frameLoop */
    needWhole(): void;
    /**
     * ass_cache_get on the bitmap cache, building with ass_bitmap_construct on a miss.
     *
     * @frameLoop
     */
    get(rst: Rasterizer, outline: CachedOutline, p: TransformParams): BitmapEntry;
    /** @frameLoop */
    private covers;
    /** Like `get`, with the pixels made. For a caller that reads them at once. @frameLoop */
    getFilled(rst: Rasterizer, outline: CachedOutline, p: TransformParams): BitmapEntry;
    /** Makes the pixels of an entry that `deferFill` left empty. @frameLoop */
    fill(rst: Rasterizer, e: BitmapEntry): void;
    /**
     * The first and last nonzero byte of each row of the finished pixels of `e`, as pairs. The
     * first is above the last for an empty row. Made once, when the entry is first used as a clip.
     * @frameLoop
     */
    clipSpansOf(e: BitmapEntry): Int32Array;
    /** ass_cache_cut: drops least recently used bitmaps until the cache fits. @frameLoop */
    cut(): void;
    clear(): void;
    /** @frameLoop */
    private construct;
    /** @frameLoop */
    private fillNeeded;
    /** What the pixels of a bitmap take: the buffer when there is one, else the size it will get. @frameLoop */
    private static pixelBytes;
    /** @frameLoop */
    private static hashKey;
}
