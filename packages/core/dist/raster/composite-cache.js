// Combined run bitmaps keyed like libass CompositeHashKey: the filter and the glyph bitmap refs.
import { Bitmap } from './bitmap.js';
import { CompositeBuilder } from './composite-builder.js';
import { FILTER_GPU, FILTER_NONZERO_SHADOW } from './filter.js';
import { CacheTable } from './lru.js';
const DEFAULT_MAX_BYTES = (128 * 1024 * 1024) / 2; // COMPOSITE_CACHE_MAX_SIZE
const ENTRY_OVERHEAD = 128;
const REF_INTS = 6;
/** libass BitmapRef list. Each combined run owns a contiguous slice. */
export class BitmapRefList {
    length = 0;
    bm = [];
    bmO = [];
    posX = new Int32Array(1);
    posY = new Int32Array(1);
    posOX = new Int32Array(1);
    posOY = new Int32Array(1);
    /** @frameLoop */
    add(bm, bmO, x, y, ox, oy) {
        const i = this.length;
        // frame-loop-ignore: grows once per new maximum glyph count
        if (i === this.posX.length)
            this.grow(2 * i);
        this.bm[i] = bm;
        this.bmO[i] = bmO;
        this.posX[i] = x;
        this.posY[i] = y;
        this.posOX[i] = ox;
        this.posOY[i] = oy;
        this.length = i + 1;
    }
    grow(cap) {
        this.posX = BitmapRefList.growI32(this.posX, cap);
        this.posY = BitmapRefList.growI32(this.posY, cap);
        this.posOX = BitmapRefList.growI32(this.posOX, cap);
        this.posOY = BitmapRefList.growI32(this.posOY, cap);
    }
    static growI32(a, cap) {
        const b = new Int32Array(cap);
        b.set(a);
        return b;
    }
}
/** libass FilterDesc. */
export class FilterDesc {
    flags = 0;
    be = 0;
    blurX = 0;
    blurY = 0;
    shadowX = 0;
    shadowY = 0;
}
export class CompositeEntry {
    lruPrev = null;
    lruNext = null;
    nextInBucket = null;
    sizeBytes = 0;
    evicted = false;
    hash;
    flags;
    be;
    blurX;
    blurY;
    shadowX;
    shadowY;
    /** Per ref: bitmap id, border bitmap id (0 for none), pos and pos_o. */
    refs;
    /**
     * Fill, border and shadow masks after filtering; empty (w = 0) when the run has none. In a
     * composite with `FILTER_GPU` they are the combined masks before any filter, and `bmS` is empty.
     */
    bm;
    bmO;
    bmS;
    /** True when the GPU makes the filtered masks, see `FILTER_GPU`. */
    gpu;
    /**
     * The masks the image list draws: the filtered fill, border and shadow. For a CPU composite
     * these are `bm`, `bmO` and `bmS`. For a GPU composite they hold size, origin and a mask id but
     * no pixels, since the GPU makes them.
     */
    fbm;
    fbmO;
    fbmS;
    /** Pixels of the filtered masks made on the CPU on demand, for a GPU composite. */
    cpuMasks = null;
    /** The batch of a GPU batcher that `uploadLast` belongs to. Set by the batcher. */
    uploadBatch = 0;
    uploadLast = -1;
    /** The glyph bitmaps still to combine, while the entry waits for `CompositeCache.resolve`. */
    pending = null;
    constructor(hash, f, refs, pool = null) {
        const gpu = (f.flags & FILTER_GPU) !== 0;
        const bordered = CompositeEntry.hasBorder(refs);
        const shadowed = (f.flags & FILTER_NONZERO_SHADOW) !== 0;
        this.bm = new Bitmap(4, pool);
        this.bmO = bordered ? new Bitmap(4, pool) : Bitmap.NONE;
        // the GPU makes the shadow of a GPU composite
        this.bmS = shadowed && !gpu ? new Bitmap(4, pool) : Bitmap.NONE;
        this.hash = hash;
        this.flags = f.flags;
        this.be = f.be;
        this.blurX = f.blurX;
        this.blurY = f.blurY;
        this.shadowX = f.shadowX;
        this.shadowY = f.shadowY;
        this.refs = refs;
        this.bm.id = ++CompositeEntry.lastMaskId;
        if (bordered)
            this.bmO.id = ++CompositeEntry.lastMaskId;
        if (this.bmS !== Bitmap.NONE)
            this.bmS.id = ++CompositeEntry.lastMaskId;
        this.gpu = gpu;
        if (this.gpu) {
            // the unfiltered masks above and the filtered ones below never share an id
            this.fbm = new Bitmap();
            this.fbmO = bordered ? new Bitmap() : Bitmap.NONE;
            this.fbmS = shadowed ? new Bitmap() : Bitmap.NONE;
            this.fbm.id = ++CompositeEntry.lastMaskId;
            if (bordered)
                this.fbmO.id = ++CompositeEntry.lastMaskId;
            if (shadowed)
                this.fbmS.id = ++CompositeEntry.lastMaskId;
        }
        else {
            this.fbm = this.bm;
            this.fbmO = this.bmO;
            this.fbmS = this.bmS;
        }
    }
    static lastMaskId = 0;
    // `refs` holds the border bitmap id of each ref, 0 for none
    static hasBorder(refs) {
        for (let i = 1; i < refs.length; i += REF_INTS)
            if (refs[i] !== 0)
                return true;
        return false;
    }
    /** An id for a mask that no other mask shares. @frameLoop */
    static newMaskId() {
        return ++CompositeEntry.lastMaskId;
    }
}
export class CompositeCache {
    table = new CacheTable();
    maxBytes;
    /** Make entries in `resolve` instead of in `get`, so a frame can look up everything first. */
    deferred = false;
    /** Glyph pixels of the composites `get` built on the spot, since creation. */
    missArea = 0;
    waiting = [];
    static MAX_FREE_LISTS = 1024;
    freeLists = [];
    freeCount = 0;
    builder = new CompositeBuilder();
    hits = 0;
    misses = 0;
    pool;
    constructor(maxBytes = DEFAULT_MAX_BYTES, pool = null) {
        this.maxBytes = maxBytes;
        this.pool = pool;
        if (pool) {
            this.table.onEvict = (e) => {
                pool.retire(e.bm.buffer);
                pool.retire(e.bmO.buffer);
                pool.retire(e.bmS.buffer);
            };
        }
    }
    setBlurKernel(kernel) {
        this.builder.setBlurKernel(kernel);
    }
    setMaskKernel(kernel) {
        this.builder.setMaskKernel(kernel);
    }
    get totalBytes() {
        return this.table.totalBytes;
    }
    /**
     * ass_cache_get on the composite cache for refs [start, start + count).
     *
     * @frameLoop
     */
    get(f, refs, start, count) {
        const hash = CompositeCache.hashKey(f, refs, start, count);
        for (let e = this.table.bucket(hash); e; e = e.nextInBucket) {
            if (e.hash === hash && CompositeCache.matches(e, f, refs, start, count)) {
                this.hits++;
                this.table.touch(e);
                return e;
            }
        }
        this.misses++;
        // frame-loop-ignore: a miss copies its key once
        const key = new Int32Array(REF_INTS * count);
        for (let i = 0; i < count; i++) {
            const j = start + i;
            const k = REF_INTS * i;
            key[k] = refs.bm[j]?.id ?? 0;
            key[k + 1] = refs.bmO[j]?.id ?? 0;
            key[k + 2] = refs.posX[j];
            key[k + 3] = refs.posY[j];
            key[k + 4] = refs.posOX[j];
            key[k + 5] = refs.posOY[j];
        }
        // frame-loop-ignore: a miss allocates its entry once
        const e = new CompositeEntry(hash, f, key, this.pool);
        if (this.deferred) {
            let own;
            if (this.freeCount > 0) {
                own = this.freeLists[--this.freeCount];
                this.freeLists[this.freeCount] = null;
            }
            else {
                // frame-loop-ignore: made for the most misses waiting at once, then used again
                own = new BitmapRefList();
            }
            for (let i = 0; i < count; i++) {
                const j = start + i;
                own.add(refs.bm[j], refs.bmO[j], refs.posX[j], refs.posY[j], refs.posOX[j], refs.posOY[j]);
            }
            e.pending = own;
            // frame-loop-ignore: the list grows to the most misses of a frame
            this.waiting.push(e);
            this.table.insert(e);
            return e;
        }
        this.builder.build(e, refs, start, count);
        for (let i = 0; i < count; i++) {
            const a = refs.bm[start + i]?.bitmap;
            const b = refs.bmO[start + i]?.bitmap;
            if (a)
                this.missArea += a.w * a.h;
            if (b)
                this.missArea += b.w * b.h;
        }
        if (e.gpu)
            this.builder.setFilteredGeometry(e);
        this.finish(e);
        this.table.insert(e);
        return e;
    }
    /** Entries `get` deferred that still have no masks, in lookup order. */
    get waitingEntries() {
        return this.waiting;
    }
    /** The filtered masks of a GPU composite with pixels, made on the CPU on first use. */
    cpuMasks(e) {
        const had = e.cpuMasks !== null;
        const masks = this.builder.cpuMasks(e);
        if (!had)
            this.table.resize(e, this.measure(e));
        return masks;
    }
    /** Stores masks made elsewhere (a raster worker) for a deferred entry. @frameLoop */
    settle(e) {
        if (e.pending)
            this.release(e.pending);
        e.pending = null;
        if (e.gpu)
            this.builder.setFilteredGeometry(e);
        this.table.resize(e, this.measure(e));
    }
    /**
     * Makes the entries `get` deferred, in the order they were looked up. Glyph bitmaps that still
     * have no pixels are filled first.
     *
     * @frameLoop
     */
    resolve(bitmaps, rst) {
        const waiting = this.waiting;
        for (let k = 0; k < waiting.length; k++) {
            const e = waiting[k];
            const refs = e.pending;
            if (!refs)
                continue;
            for (let i = 0; i < refs.length; i++) {
                const bm = refs.bm[i];
                if (bm)
                    bitmaps.fill(rst, bm);
                const bmO = refs.bmO[i];
                if (bmO)
                    bitmaps.fill(rst, bmO);
            }
            this.builder.build(e, refs, 0, refs.length);
            this.settle(e);
        }
        waiting.length = 0;
    }
    /** Lets go of the bitmaps and keeps the arrays for another miss. @frameLoop */
    release(list) {
        if (this.freeCount >= CompositeCache.MAX_FREE_LISTS)
            return;
        for (let i = 0; i < list.length; i++) {
            list.bm[i] = null;
            list.bmO[i] = null;
        }
        list.length = 0;
        this.freeLists[this.freeCount++] = list;
    }
    /** @frameLoop */
    finish(e) {
        e.sizeBytes = this.measure(e);
    }
    /** @frameLoop */
    measure(e) {
        const cpu = e.cpuMasks;
        return (ENTRY_OVERHEAD +
            4 * e.refs.length +
            Math.max(e.bm.buffer.length, e.bm.stride * e.bm.h) +
            Math.max(e.bmO.buffer.length, e.bmO.stride * e.bmO.h) +
            Math.max(e.bmS.buffer.length, e.bmS.stride * e.bmS.h) +
            (cpu ? cpu.bm.stride * cpu.bm.h + cpu.bmO.stride * cpu.bmO.h + cpu.bmS.stride * cpu.bmS.h : 0));
    }
    /** Marks an entry as just used, like a lookup hit. @frameLoop */
    touch(e) {
        this.table.touch(e);
    }
    /** @frameLoop */
    cut() {
        this.table.cut(this.maxBytes);
    }
    clear() {
        this.table.clear();
    }
    /** @frameLoop */
    static matches(e, f, refs, start, count) {
        if (e.flags !== f.flags ||
            e.be !== f.be ||
            e.blurX !== f.blurX ||
            e.blurY !== f.blurY ||
            e.shadowX !== f.shadowX ||
            e.shadowY !== f.shadowY ||
            e.refs.length !== REF_INTS * count) {
            return false;
        }
        const k = e.refs;
        for (let i = 0; i < count; i++) {
            const j = start + i;
            const o = REF_INTS * i;
            if (k[o] !== (refs.bm[j]?.id ?? 0) ||
                k[o + 1] !== (refs.bmO[j]?.id ?? 0) ||
                k[o + 2] !== refs.posX[j] ||
                k[o + 3] !== refs.posY[j] ||
                k[o + 4] !== refs.posOX[j] ||
                k[o + 5] !== refs.posOY[j]) {
                return false;
            }
        }
        return true;
    }
    /** @frameLoop */
    static hashKey(f, refs, start, count) {
        let h = Math.imul(f.flags ^ (f.be << 8), 0x9e3779b1);
        h = Math.imul(h ^ f.blurX, 0x85ebca6b) ^ f.blurY;
        h = Math.imul(h ^ f.shadowX, 0xc2b2ae35) ^ f.shadowY;
        for (let i = start; i < start + count; i++) {
            h = Math.imul(h ^ (refs.bm[i]?.id ?? 0), 0x27d4eb2f) ^ (refs.bmO[i]?.id ?? 0);
            h = Math.imul(h ^ refs.posX[i], 0x165667b1) ^ refs.posY[i];
            h = Math.imul(h ^ refs.posOX[i], 0x9e3779b1) ^ refs.posOY[i];
        }
        return h ^ (h >>> 15);
    }
}
