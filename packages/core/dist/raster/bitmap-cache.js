// Glyph bitmaps keyed like libass BitmapHashKey: outline, subpixel offset and quantized matrix.
import { AssOutline } from '../geometry/outline.js';
import { restoreTransform } from '../geometry/transform.js';
import { Bitmap } from './bitmap.js';
import { CacheTable } from './lru.js';
import { fillBitmap, shapeSource } from './outline-to-bitmap.js';
const DEFAULT_MAX_BYTES = 128 * 1024 * 1024; // BITMAP_CACHE_MAX_SIZE
const ENTRY_OVERHEAD = 128;
const WINDOW_MIN_BYTES = 16 * 1024 * 1024; // smaller masks are made whole
const FAR = 0x3fffffff;
const WINDOW_MARGIN = 128; // so that a mask which moves a little keeps its pixels
export class BitmapEntry {
    lruPrev = null;
    lruNext = null;
    nextInBucket = null;
    sizeBytes = 0;
    evicted = false;
    /** Unique for the cache's lifetime, so composite keys can name the bitmap. */
    id;
    hash;
    outlineId;
    subpixelX;
    subpixelY;
    mx0;
    mx1;
    my0;
    my1;
    mz0;
    mz1;
    /** Empty (w = 0) when the outline gave no pixels. */
    bitmap;
    /** Set while the size is known but the pixels are not made yet (see `BitmapCache.deferFill`). */
    lines = null;
    /** Set instead of `lines` while a raster worker is to shape and fill the mask from its outline. */
    source = null;
    /** The whole mask, when `bitmap` is only the part of it near the frame, else null. */
    whole = null;
    // what `bitmap` covers, without limit on a side where it reaches the edge of the mask
    coverX0 = -FAR;
    coverY0 = -FAR;
    coverX1 = FAR;
    coverY1 = FAR;
    /** First and last nonzero byte of each row of `bitmap` for an entry used as a clip, null before. */
    clipSpans = null;
    constructor(id, hash, outlineId, p, pool = null) {
        this.bitmap = new Bitmap(4, pool);
        this.id = id;
        this.hash = hash;
        this.outlineId = outlineId;
        this.subpixelX = p.subpixelX;
        this.subpixelY = p.subpixelY;
        this.mx0 = p.mx0;
        this.mx1 = p.mx1;
        this.my0 = p.my0;
        this.my1 = p.my1;
        this.mz0 = p.mz0;
        this.mz1 = p.mz1;
    }
}
export class BitmapCache {
    static LINE_BYTES = 40; // one captured line, as a kernel packs it
    table = new CacheTable();
    m = new Float64Array(9);
    outline0 = new AssOutline();
    outline1 = new AssOutline();
    nextId = 1;
    pool;
    maxBytes;
    /** Size new bitmaps and keep their lines, so the pixels are made later, maybe on another thread. */
    deferFill = false;
    /** With `deferFill`: a mask of enough outline points waits as its outline, not as its lines. */
    deferOutlines = false;
    /** Below this many outline points, making a mask costs less than sending its outline. */
    outlineJobMinPoints = 1000;
    /** Outline points of the masks made so far, and the time `construct` took. Counters for the pool rules. */
    missPoints = 0;
    constructMs = 0;
    /** Outline points of the masks that wait as outlines; the renderer sets it to 0 each frame. */
    jobPoints = 0;
    /** @internal Masks of more bytes may be made in part. Changed by tests only. */
    partsAbove = WINDOW_MIN_BYTES;
    /** Set once an entry holds only a part of its mask. */
    hasParts = false;
    // the part of the screen that `get` needs, or the whole mask
    whole = true;
    needX0 = 0;
    needY0 = 0;
    needX1 = 0;
    needY1 = 0;
    hits = 0;
    misses = 0;
    constructor(maxBytes = DEFAULT_MAX_BYTES, pool = null) {
        this.maxBytes = maxBytes;
        this.pool = pool;
        if (pool)
            this.table.onEvict = (e) => pool.retire(e.bitmap.buffer);
    }
    get totalBytes() {
        return this.table.totalBytes;
    }
    /** Lets `get` make only the part of a huge mask inside this rectangle of the screen. @frameLoop */
    needOnly(x0, y0, x1, y1) {
        this.whole = false;
        this.needX0 = x0;
        this.needY0 = y0;
        this.needX1 = x1;
        this.needY1 = y1;
    }
    /** @frameLoop */
    needWhole() {
        this.whole = true;
    }
    /**
     * ass_cache_get on the bitmap cache, building with ass_bitmap_construct on a miss.
     *
     * @frameLoop
     */
    get(rst, outline, p) {
        const hash = BitmapCache.hashKey(outline.id, p);
        for (let e = this.table.bucket(hash); e; e = e.nextInBucket) {
            if (e.hash === hash &&
                e.outlineId === outline.id &&
                e.subpixelX === p.subpixelX &&
                e.subpixelY === p.subpixelY &&
                e.mx0 === p.mx0 &&
                e.mx1 === p.mx1 &&
                e.my0 === p.my0 &&
                e.my1 === p.my1 &&
                e.mz0 === p.mz0 &&
                e.mz1 === p.mz1 &&
                (!e.whole || this.covers(e, p))) {
                this.hits++;
                this.table.touch(e);
                return e;
            }
        }
        this.misses++;
        // frame-loop-ignore: a miss allocates its entry once
        const e = new BitmapEntry(this.nextId++, hash, outline.id, p, this.pool);
        this.construct(rst, outline, e, p);
        this.table.insert(e);
        return e;
    }
    /** @frameLoop */
    covers(e, p) {
        return (!this.whole &&
            e.coverX0 <= this.needX0 - p.posX &&
            e.coverY0 <= this.needY0 - p.posY &&
            e.coverX1 >= this.needX1 - p.posX &&
            e.coverY1 >= this.needY1 - p.posY);
    }
    /** Like `get`, with the pixels made. For a caller that reads them at once. @frameLoop */
    getFilled(rst, outline, p) {
        const e = this.get(rst, outline, p);
        this.fill(rst, e);
        return e;
    }
    /** Makes the pixels of an entry that `deferFill` left empty. @frameLoop */
    fill(rst, e) {
        const lines = e.lines;
        const source = e.source;
        if (!lines && !source)
            return;
        if (lines) {
            rst.restoreLines(lines);
        }
        else if (source) {
            shapeSource(rst, e.bitmap, source.outline0, source.outline1, source.matrix, source.persp, this.outline0, this.outline1);
        }
        const before = BitmapCache.pixelBytes(e.bitmap) + (e.clipSpans?.byteLength ?? 0);
        fillBitmap(rst, e.bitmap);
        e.lines = null;
        e.source = null;
        e.clipSpans = null;
        // the buffer exists now, and a pooled one can be longer than the size asked for
        this.table.resize(e, e.sizeBytes + BitmapCache.pixelBytes(e.bitmap) - before);
    }
    /**
     * The first and last nonzero byte of each row of the finished pixels of `e`, as pairs. The
     * first is above the last for an empty row. Made once, when the entry is first used as a clip.
     * @frameLoop
     */
    clipSpansOf(e) {
        if (e.clipSpans)
            return e.clipSpans;
        const bm = e.bitmap;
        // frame-loop-ignore: made once per clip bitmap
        const spans = new Int32Array(2 * bm.h);
        const buf = bm.buffer;
        for (let row = 0; row < bm.h; row++) {
            const base = row * bm.stride;
            let first = 0;
            let last = bm.w - 1;
            while (first <= last && buf[base + first] === 0)
                first++;
            while (last >= first && buf[base + last] === 0)
                last--;
            spans[2 * row] = first;
            spans[2 * row + 1] = last;
        }
        e.clipSpans = spans;
        if (!e.evicted)
            this.table.resize(e, e.sizeBytes + spans.byteLength);
        return spans;
    }
    /** ass_cache_cut: drops least recently used bitmaps until the cache fits. @frameLoop */
    cut() {
        this.table.cut(this.maxBytes);
    }
    clear() {
        this.table.clear();
    }
    // ass_bitmap_construct
    /** @frameLoop */
    construct(rst, src, e, p) {
        const began = performance.now();
        const points = src.outline0.nPoints + src.outline1.nPoints;
        this.missPoints += points;
        const m = this.m;
        restoreTransform(src.cbox, e.subpixelX, e.subpixelY, e.mx0, e.mx1, e.my0, e.my1, e.mz0, e.mz1, m);
        const persp = e.mz0 !== 0 || e.mz1 !== 0;
        const shaped = shapeSource(rst, e.bitmap, src.outline0, src.outline1, m, persp, this.outline0, this.outline1);
        if (!shaped) {
            e.bitmap.w = 0;
            e.bitmap.h = 0;
        }
        else if (!this.whole && e.bitmap.stride * e.bitmap.h > this.partsAbove) {
            this.fillNeeded(rst, e, p);
        }
        else if (this.deferOutlines && points >= this.outlineJobMinPoints) {
            this.jobPoints += points;
            // frame-loop-ignore: a deferred miss keeps its source once
            e.source = { outline0: src.outline0, outline1: src.outline1, matrix: m.slice(), persp };
        }
        else if (this.deferFill &&
            rst.lineCount * BitmapCache.LINE_BYTES <= e.bitmap.stride * e.bitmap.h) {
            // Lines bigger than the pixels cost more to copy to a raster worker than to fill here.
            // frame-loop-ignore: a deferred miss keeps its lines once
            e.lines = rst.captureLines();
        }
        else {
            fillBitmap(rst, e.bitmap);
        }
        e.sizeBytes =
            ENTRY_OVERHEAD +
                BitmapCache.pixelBytes(e.bitmap) +
                8 * points +
                src.outline0.nSegments +
                src.outline1.nSegments;
        this.constructMs += performance.now() - began;
    }
    // Cuts the mask that shapeBitmap sized to the tiles the screen needs, at least one, and fills them.
    /** @frameLoop */
    fillNeeded(rst, e, p) {
        const bm = e.bitmap;
        const { left, top, w, h } = bm;
        const mask = rst.tileMask;
        const x0 = this.needX0 - p.posX - left - WINDOW_MARGIN;
        const y0 = this.needY0 - p.posY - top - WINDOW_MARGIN;
        const x1 = this.needX1 - p.posX - left + WINDOW_MARGIN;
        const y1 = this.needY1 - p.posY - top + WINDOW_MARGIN;
        const tile = mask + 1;
        const wx0 = Math.min(Math.max(x0, 0), w - tile) & ~mask;
        const wy0 = Math.min(Math.max(y0, 0), h - tile) & ~mask;
        const wx1 = (Math.min(Math.max(x1, wx0 + tile), w) + mask) & ~mask;
        const wy1 = (Math.min(Math.max(y1, wy0 + tile), h) + mask) & ~mask;
        this.hasParts = true;
        // frame-loop-ignore: a miss on a huge mask
        e.whole = { xMin: left, yMin: top, xMax: left + w, yMax: top + h };
        if (x0 > 0)
            e.coverX0 = left + Math.min(x0, w);
        if (y0 > 0)
            e.coverY0 = top + Math.min(y0, h);
        if (x1 < w)
            e.coverX1 = left + Math.max(x1, 0);
        if (y1 < h)
            e.coverY1 = top + Math.max(y1, 0);
        bm.setSize(wx1 - wx0, wy1 - wy0);
        bm.left = left + wx0;
        bm.top = top + wy0;
        bm.allocate();
        rst.fillWindow(bm.buffer, left, top, w, h, bm.stride, wx0, wy0, bm.w, bm.h);
    }
    /** What the pixels of a bitmap take: the buffer when there is one, else the size it will get. @frameLoop */
    static pixelBytes(bm) {
        return Math.max(bm.buffer.length, bm.stride * bm.h);
    }
    /** @frameLoop */
    static hashKey(outlineId, p) {
        let h = Math.imul(outlineId, 0x9e3779b1);
        h = Math.imul(h ^ p.subpixelX, 0x85ebca6b) ^ p.subpixelY;
        h = Math.imul(h ^ p.mx0, 0xc2b2ae35) ^ p.mx1;
        h = Math.imul(h ^ p.my0, 0x27d4eb2f) ^ p.my1;
        h = Math.imul(h ^ p.mz0, 0x165667b1) ^ p.mz1;
        return h ^ (h >>> 15);
    }
}
