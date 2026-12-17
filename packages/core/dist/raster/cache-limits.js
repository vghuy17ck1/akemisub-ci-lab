// Cache size limits as libass ass_set_cache_limits (ass_render_api.c) sets them.
import { AkemiSubError } from '../errors/akemisub-error.js';
const MEGABYTE = 1024 * 1024;
const COMPOSITE_CACHE_RATIO = 2;
/** The mask buffer pool keeps at most the bytes of the two caches divided by this. */
export const BUFFER_POOL_RATIO = 3;
/** Kernel memory for mask buffers beyond what the caches hold: the blocks of the last frame wait for release. */
export const BUFFER_REGION_HELD_BYTES = 16 * MEGABYTE;
export const DEFAULT_BITMAP_CACHE_BYTES = 128 * MEGABYTE;
export const DEFAULT_COMPOSITE_CACHE_BYTES = DEFAULT_BITMAP_CACHE_BYTES / COMPOSITE_CACHE_RATIO;
function checkCount(name, value) {
    if (!Number.isInteger(value) || value < 0) {
        throw new AkemiSubError('invalid-argument', `${name} must be a non-negative integer`, {
            details: { [name]: value },
        });
    }
}
/** Bytes of kernel memory to ask for mask buffers: what the two caches may hold, and the held blocks. */
export function bufferRegionBytes(limits) {
    return limits.bitmapBytes + limits.compositeBytes + BUFFER_REGION_HELD_BYTES;
}
/** The limits of one of `parties` renderers that draw the same track between them. */
export function splitCacheLimits(limits, parties, defaultGlyphMax) {
    const { glyphMax, bitmapBytes, compositeBytes } = resolveCacheLimits(limits, defaultGlyphMax);
    const megabytes = Math.floor((bitmapBytes + compositeBytes) / parties / MEGABYTE);
    // 0 would mean the default size
    return {
        glyphMax: Math.ceil(glyphMax / parties),
        bitmapMaxMegabytes: Math.max(megabytes, 1),
    };
}
/** An explicit size is split like libass does: a third for composites, the rest for bitmaps. */
export function resolveCacheLimits(limits, defaultGlyphMax) {
    const glyphMax = limits.glyphMax ?? 0;
    const megabytes = limits.bitmapMaxMegabytes ?? 0;
    checkCount('glyphMax', glyphMax);
    checkCount('bitmapMaxMegabytes', megabytes);
    if (!megabytes) {
        return {
            glyphMax: glyphMax || defaultGlyphMax,
            bitmapBytes: DEFAULT_BITMAP_CACHE_BYTES,
            compositeBytes: DEFAULT_COMPOSITE_CACHE_BYTES,
        };
    }
    const total = megabytes * MEGABYTE;
    const compositeBytes = Math.floor(total / (COMPOSITE_CACHE_RATIO + 1));
    return {
        glyphMax: glyphMax || defaultGlyphMax,
        bitmapBytes: total - compositeBytes,
        compositeBytes,
    };
}
