export interface CacheCounters {
    hits: number;
    misses: number;
}
/** Work done by one frame, or by all frames since the renderer was made. */
export declare class FrameCounters {
    frames: number;
    /** Events active at the frame time. */
    activeEvents: number;
    /** Events drawn from their kept images without laying them out again. */
    replayedEvents: number;
    readonly composite: CacheCounters;
    readonly bitmap: CacheCounters;
    readonly outline: CacheCounters;
    /** Runs shaped from kept glyphs (hits) and by the shaper (misses). */
    readonly shape: CacheCounters;
    private readonly time;
    get renderMs(): number;
    set renderMs(value: number);
    /** Sets the render time to the time since `start[0]`, with no number boxed on the way. @frameLoop */
    setRenderMsSince(start: Float64Array): void;
    /** @frameLoop */
    addFrame(last: FrameCounters): void;
}
/** Current fill of the caches. Composite and bitmap are in bytes, outline in entries. */
export interface CacheSizes {
    compositeBytes: number;
    compositeMaxBytes: number;
    bitmapBytes: number;
    bitmapMaxBytes: number;
    outlineEntries: number;
    outlineMaxEntries: number;
}
export interface CpuRendererStats {
    readonly last: FrameCounters;
    readonly total: FrameCounters;
    readonly caches: CacheSizes;
}
export declare function newRendererStats(): CpuRendererStats;
/** Adds the frame in `last` to `total`. @frameLoop */
export declare function addToTotal(stats: CpuRendererStats): void;
