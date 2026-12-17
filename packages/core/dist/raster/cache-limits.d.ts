/** The mask buffer pool keeps at most the bytes of the two caches divided by this. */
export declare const BUFFER_POOL_RATIO = 3;
/** Kernel memory for mask buffers beyond what the caches hold: the blocks of the last frame wait for release. */
export declare const BUFFER_REGION_HELD_BYTES: number;
export declare const DEFAULT_BITMAP_CACHE_BYTES: number;
export declare const DEFAULT_COMPOSITE_CACHE_BYTES: number;
/** Advanced setting. Higher values use more memory and re-render less on scripts with many large static events. */
export interface CacheLimits {
    /** Outline cache entries. 0 or unset keeps the default. */
    readonly glyphMax?: number;
    /** Bitmap and composite caches together, in MiB. 0 or unset keeps the default sizes. */
    readonly bitmapMaxMegabytes?: number;
}
export interface ResolvedCacheLimits {
    readonly glyphMax: number;
    readonly bitmapBytes: number;
    readonly compositeBytes: number;
}
/** Bytes of kernel memory to ask for mask buffers: what the two caches may hold, and the held blocks. */
export declare function bufferRegionBytes(limits: ResolvedCacheLimits): number;
/** The limits of one of `parties` renderers that draw the same track between them. */
export declare function splitCacheLimits(limits: CacheLimits, parties: number, defaultGlyphMax: number): CacheLimits;
/** An explicit size is split like libass does: a third for composites, the rest for bitmaps. */
export declare function resolveCacheLimits(limits: CacheLimits, defaultGlyphMax: number): ResolvedCacheLimits;
