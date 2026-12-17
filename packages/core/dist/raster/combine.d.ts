import type { OutlineCache } from '../geometry/outline-cache.js';
import type { EventLayoutArena } from '../layout/arena.js';
import type { FrameScaleState } from '../layout/scale.js';
import type { BitmapCache } from './bitmap-cache.js';
import { BitmapRefList, type CompositeCache, type CompositeEntry, FilterDesc } from './composite-cache.js';
import type { Rasterizer } from './rasterizer.js';
/** libass CombinedBitmapInfo for every run of one event. */
export declare class CombinedRuns {
    count: number;
    capacity: number;
    c0: Uint32Array;
    c1: Uint32Array;
    c2: Uint32Array;
    c3: Uint32Array;
    effectType: Int32Array;
    effectTiming: Int32Array;
    leftmostX: Int32Array;
    x: Int32Array;
    y: Int32Array;
    refStart: Int32Array;
    refCount: Int32Array;
    filters: FilterDesc[];
    /** Fill and border masks of each run, null when the run has no bitmaps. */
    images: (CompositeEntry | null)[];
    readonly refs: BitmapRefList;
    constructor(capacity?: number);
    /** @frameLoop */
    addRun(): number;
    private grow;
    private static growU32;
    private static growI32;
}
/**
 * Caches and scratch shared by every event of a renderer. Bitmaps are keyed by outline id, so
 * `bitmaps` must only ever see outlines from `outlines`.
 */
export declare class GlyphRasterContext {
    readonly rasterizer: Rasterizer;
    readonly outlines: OutlineCache;
    readonly bitmaps: BitmapCache;
    readonly composites: CompositeCache;
    /** Make composites unfiltered, for a device whose GPU filters them. Set before a frame. */
    deferFilters: boolean;
    /** Skips runs that no pixel of the frame can show. Turn off to compare with drawing all of them. */
    cullOffscreen: boolean;
    /** @internal Test hook: false computes the cull blur and the glyph matrix afresh every time. */
    reuseCull: boolean;
    private static readonly CULL_SLACK;
    private readonly params;
    private readonly blur;
    private readonly cullBlur;
    private readonly cullGrowth;
    private bm;
    private bmO;
    private qBlur;
    private qScaleX;
    private qScaleY;
    private qValueX;
    private qValueY;
    private qMaskX;
    private qMaskY;
    private qPadW;
    private qPadH;
    private qGrowthOk;
    private matrixFor;
    private posX;
    private posY;
    private posOX;
    private posOY;
    /** Makes the composites a frame asked for. Call after the last `renderAndCombine` of the frame. @frameLoop */
    resolvePending(): void;
    constructor(rasterizer: Rasterizer, outlines: OutlineCache, bitmaps: BitmapCache, composites: CompositeCache);
    /**
     * render_and_combine_glyphs up to the composite lookup.
     *
     * @frameLoop
     */
    renderAndCombine(a: EventLayoutArena, s: FrameScaleState, out: CombinedRuns): void;
    /** @frameLoop */
    private static filterFlags;
    /** @frameLoop */
    private startRun;
    /** @frameLoop */
    private needOfRun;
    /** @frameLoop */
    private static dropTooLarge;
    /** @frameLoop */
    private quantizeBlurPair;
    /** @frameLoop */
    private glyphMatrix;
    /** @frameLoop */
    private static runEnd;
    /** @frameLoop */
    private runReachesFrame;
    /** @frameLoop */
    private glyphReachesFrame;
    /**
     * get_bitmap_glyph. Sets bm, bmO and their positions, returns the updated leftmost x.
     *
     * @frameLoop
     */
    private getBitmapGlyph;
    /** @frameLoop */
    private boxMatrix;
}
