// The mask atlas of the WebGPU tier: one storage buffer of pages, where a mask is stored row by
// row (stride = width) at a 4 byte aligned offset. Pages, scratch pages and the least recently
// used page clearing are those of GpuAtlas, only a page is filled by a bump pointer, not shelves.
import { GpuAtlas } from './gpu-atlas.js';
/** Bytes of a page. A mask never crosses a page. */
export const LINEAR_PAGE_BYTES = 4 * 1024 * 1024;
const MIN_PAGE_BYTES = 64 * 1024;
const SCRATCH_PAGES = 2;
const MAX_BYTES = 256 * 1024 * 1024;
/** Masks up to this width and height stay in the atlas between frames. */
export const LINEAR_KEEP_SIDE = 1024;
/** Options for an atlas of at most `maxBytes`, the most the device binds. `pageSize` in bytes. */
export function linearAtlasOptions(maxBytes, override = {}) {
    const pageSize = Math.max(MIN_PAGE_BYTES, override.pageSize ?? LINEAR_PAGE_BYTES);
    const pages = Math.floor(Math.min(MAX_BYTES, maxBytes) / pageSize);
    if (pages <= SCRATCH_PAGES)
        throw new Error('the device binds too little storage for the atlas');
    return {
        scratchPages: SCRATCH_PAGES,
        maxPages: pages - SCRATCH_PAGES,
        ...override,
        pageSize,
    };
}
/** Masks whose rows are at most this many bytes wider than the mask keep their row pitch. */
const PITCH_SLACK = 32;
/** The bytes from row to row a mask of width `w` and source row `stride` has in the atlas. */
export function uploadPitch(stride, w) {
    return stride > w && stride <= w + PITCH_SLACK ? stride : w;
}
/** The bytes a mask of `h` rows takes in the atlas, rounded to 4 for the next one. */
export function bytesFor(pitch, w, h) {
    return (pitch * (h - 1) + w + 3) & ~3;
}
export class LinearAtlas extends GpuAtlas {
    // per page: bytes in use
    top;
    constructor(options) {
        super(options);
        this.top = new Int32Array(options.scratchPages + options.maxPages);
    }
    // Sets `page` and `x`, the byte offset in the buffer; `y` stays 0
    tryShelf(page, w, h) {
        const bytes = (w * h + 3) & ~3;
        const used = this.top[page];
        if (used + bytes > this.pageSize)
            return false;
        this.page = page;
        this.x = page * this.pageSize + used;
        this.y = 0;
        this.top[page] = used + bytes;
        return true;
    }
    clearShelves(page) {
        // the base constructor does not clear pages, so `top` exists whenever this runs
        this.top[page] = 0;
    }
}
