// Where masks live in the atlas pages of the GPU tiers. Layers 0 to `scratchPages - 1` are
// scratch: they hold the pixels that last one frame (vector clip results, backgrounds, masks too
// large to keep) and start empty for every batch. The layers after them are persistent: a mask
// with a `maskId` stays there between frames and is uploaded once. When the persistent layers are
// full, the least recently used layer is cleared as a whole, so no per-mask free lists are needed.
// Layer memory is `pageSize * pageSize` bytes, so `maxPages` is the memory limit.
/** Layer size, scratch layers and the memory limit shared by the GL and WebGPU tiers. */
const PAGE_SIZE = 2048;
const SCRATCH_PAGES = 2;
const MAX_BYTES = 256 * 1024 * 1024;
/** A mask drawn within this many frames is live when layers are checked for reuse. */
export const LIVE_MASK_FRAMES = 4;
/** A layer whose live masks are under this share of its mask bytes is cleared before the texture grows. */
export const SPARSE_LAYER_SHARE = 0.25; // animations leave one-use masks that fill layers with dead bytes
/** Options for a device with an array texture. Hardware limits can lower the sizes. */
export function arrayAtlasOptions(maxTextureSize, maxLayers, override = {}) {
    const pageSize = Math.min(PAGE_SIZE, maxTextureSize);
    const layers = Math.min(maxLayers, Math.floor(MAX_BYTES / (pageSize * pageSize)));
    return {
        pageSize,
        scratchPages: SCRATCH_PAGES,
        maxPages: Math.max(1, layers - SCRATCH_PAGES),
        ...override,
    };
}
export class GpuAtlas {
    pageSize;
    scratchPages;
    maxPages;
    /** Position of the last placement: layer, x and y. */
    page = 0;
    x = 0;
    y = 0;
    /** Persistent layers in use. They are allocated in powers of two, so the texture grows rarely. */
    allocated = 0;
    /** Masks found, masks placed, layers cleared to make room. */
    hits = 0;
    placed = 0;
    evictions = 0;
    shelfX;
    shelfY;
    shelfH;
    // per layer: the frame and the batch that last used it
    usedFrame;
    usedBatch;
    // per layer, filled by `evictSparse`: mask bytes resident and drawn in the last frames
    layerBytes;
    layerLive;
    frame = 0;
    batch = 0;
    cursor = 0;
    // resident masks: id to slot, and the slot's layer, x, y
    slots = new Map();
    slotId = new Int32Array(256);
    slotPage = new Int32Array(256);
    slotX = new Int32Array(256);
    slotY = new Int32Array(256);
    slotTop = 0;
    // per slot: the last frame that drew the mask, and its size in bytes
    slotUsed = new Int32Array(256);
    slotBytes = new Int32Array(256);
    free = [];
    constructor(options) {
        this.pageSize = options.pageSize;
        this.scratchPages = options.scratchPages;
        this.maxPages = options.maxPages;
        const layers = options.scratchPages + options.maxPages;
        this.shelfX = new Int32Array(layers);
        this.shelfY = new Int32Array(layers);
        this.shelfH = new Int32Array(layers);
        this.usedFrame = new Float64Array(layers);
        this.usedBatch = new Float64Array(layers);
        this.layerBytes = new Float64Array(layers);
        this.layerLive = new Float64Array(layers);
    }
    /** Layers the texture needs. */
    get depth() {
        return this.scratchPages + this.allocated;
    }
    beginFrame() {
        this.frame++;
    }
    /** Empties the scratch layers. Layers used by the earlier batch can be cleared from now on. */
    beginBatch() {
        this.batch++;
        for (let p = 0; p < this.scratchPages; p++)
            this.clearShelves(p);
    }
    /** Looks for a resident mask. Sets `page`, `x`, `y` and returns true when it is there. */
    find(id) {
        const slot = this.slots.get(id);
        if (slot === undefined)
            return false;
        this.slotUsed[slot] = this.frame;
        this.page = this.slotPage[slot];
        this.x = this.slotX[slot];
        this.y = this.slotY[slot];
        this.touch(this.page);
        this.hits++;
        return true;
    }
    /**
     * Finds room for a mask of `w` x `h` that stays, and remembers it under `id`. Sets `page`, `x`
     * and `y`. False when every persistent layer is in use by the batch being built.
     */
    keep(id, w, h) {
        if (!this.placePersistent(w, h))
            return false;
        this.touch(this.page);
        const slot = this.takeSlot();
        this.slotId[slot] = id;
        this.slotUsed[slot] = this.frame;
        this.slotBytes[slot] = w * h;
        this.slotPage[slot] = this.page;
        this.slotX[slot] = this.x;
        this.slotY[slot] = this.y;
        this.slots.set(id, slot);
        this.placed++;
        return true;
    }
    /** Finds room for pixels that last this batch. False when the scratch layers are full. */
    scratch(w, h) {
        for (let p = 0; p < this.scratchPages; p++) {
            if (this.tryShelf(p, w, h))
                return true;
        }
        return false;
    }
    placePersistent(w, h) {
        const base = this.scratchPages;
        const n = this.allocated;
        for (let t = 0; t < n; t++) {
            const p = base + ((this.cursor + t) % n);
            if (this.tryShelf(p, w, h)) {
                this.cursor = p - base;
                return true;
            }
        }
        if (this.evictSparse(w, h))
            return true;
        if (n < this.maxPages) {
            this.allocated = Math.min(this.maxPages, Math.max(1, 2 * n));
            this.cursor = n;
            // the first new layer is empty, so the mask fits
            return this.tryShelf(base + n, w, h);
        }
        return this.evictAndPlace(w, h);
    }
    // Clears the layer with the smallest share of live mask bytes, if that is under the limit. Of
    // equal shares the layer used longest ago goes. Layers the batch draws from stay.
    evictSparse(w, h) {
        const bytes = this.layerBytes;
        const live = this.layerLive;
        bytes.fill(0);
        live.fill(0);
        const from = this.frame - LIVE_MASK_FRAMES;
        for (let s = 0; s < this.slotTop; s++) {
            if (this.slotId[s] === 0)
                continue;
            const page = this.slotPage[s];
            const size = this.slotBytes[s];
            bytes[page] = bytes[page] + size;
            if (this.slotUsed[s] > from)
                live[page] = live[page] + size;
        }
        const base = this.scratchPages;
        let victim = -1;
        let share = SPARSE_LAYER_SHARE;
        for (let p = base; p < base + this.allocated; p++) {
            if (this.usedBatch[p] === this.batch)
                continue;
            const total = bytes[p];
            const mine = total === 0 ? 0 : live[p] / total;
            const older = victim >= 0 && this.usedFrame[p] < this.usedFrame[victim];
            if (mine < share || (mine === share && older)) {
                share = mine;
                victim = p;
            }
        }
        return victim >= 0 && this.clearAndPlace(victim, w, h);
    }
    // Clears the persistent layer that was used longest ago, except those the batch draws from.
    evictAndPlace(w, h) {
        const base = this.scratchPages;
        let victim = -1;
        for (let p = base; p < base + this.allocated; p++) {
            if (this.usedBatch[p] === this.batch)
                continue;
            if (victim < 0 || this.usedFrame[p] < this.usedFrame[victim]) {
                victim = p;
            }
        }
        return victim >= 0 && this.clearAndPlace(victim, w, h);
    }
    clearAndPlace(victim, w, h) {
        this.evictions++;
        for (let s = 0; s < this.slotTop; s++) {
            if (this.slotId[s] !== 0 && this.slotPage[s] === victim) {
                this.slots.delete(this.slotId[s]);
                this.slotId[s] = 0;
                this.free.push(s);
            }
        }
        this.clearShelves(victim);
        this.usedFrame[victim] = 0;
        this.cursor = victim - this.scratchPages;
        return this.tryShelf(victim, w, h);
    }
    touch(page) {
        this.usedFrame[page] = this.frame;
        this.usedBatch[page] = this.batch;
    }
    clearShelves(page) {
        this.shelfX[page] = 0;
        this.shelfY[page] = 0;
        this.shelfH[page] = 0;
    }
    // Next fit shelf packing in one layer. A shelf is as tall as its first mask.
    tryShelf(page, w, h) {
        const size = this.pageSize;
        const sx = this.shelfX[page];
        const sh = this.shelfH[page];
        const sy = this.shelfY[page];
        if (sx + w <= size && h <= sh) {
            this.page = page;
            this.x = sx;
            this.y = sy;
            this.shelfX[page] = sx + w;
            return true;
        }
        const y = sy + sh;
        if (y + h > size || w > size)
            return false;
        this.shelfY[page] = y;
        this.shelfH[page] = h;
        this.shelfX[page] = w;
        this.page = page;
        this.x = 0;
        this.y = y;
        return true;
    }
    takeSlot() {
        const reused = this.free.pop();
        if (reused !== undefined)
            return reused;
        const slot = this.slotTop++;
        // frame-loop-ignore: grows only when more masks are resident than ever before
        if (slot === this.slotId.length)
            this.growSlots(2 * slot);
        return slot;
    }
    growSlots(capacity) {
        this.slotId = GpuAtlas.grown(this.slotId, capacity);
        this.slotPage = GpuAtlas.grown(this.slotPage, capacity);
        this.slotX = GpuAtlas.grown(this.slotX, capacity);
        this.slotUsed = GpuAtlas.grown(this.slotUsed, capacity);
        this.slotBytes = GpuAtlas.grown(this.slotBytes, capacity);
        this.slotY = GpuAtlas.grown(this.slotY, capacity);
    }
    static grown(a, capacity) {
        const b = new Int32Array(capacity);
        b.set(a);
        return b;
    }
}
