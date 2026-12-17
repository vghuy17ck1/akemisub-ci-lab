import { libassAscDesc, realDimSize } from '@akemisub/text';
import { parseAssDrawing } from './drawing.js';
import { buildGlyphOutline } from './glyph-outline.js';
import { AssOutline, OUTLINE_CONTOUR_END, OUTLINE_LINE_SEGMENT, resetRect, STROKER_PRECISION, zeroRect, } from './outline.js';
import { OutlineStroker } from './stroker.js';
// 3000 glyphs, or 1000 on devices that report 2 GB of memory or less. libass keeps 10000.
export const DEFAULT_OUTLINE_MAX = 3000;
const LOW_MEMORY_OUTLINE_MAX = 1000;
/** The glyph limit when none is given. Only Chromium browsers report the device memory. */
export function defaultOutlineMax() {
    const memory = globalThis.navigator?.deviceMemory;
    return typeof memory === 'number' && memory <= 2 ? LOW_MEMORY_OUTLINE_MAX : DEFAULT_OUTLINE_MAX;
}
function finalizeCbox(outline0, outline1, cbox) {
    resetRect(cbox);
    outline0.updateCbox(cbox);
    outline1.updateCbox(cbox);
    if (cbox.xMin > cbox.xMax || cbox.yMin > cbox.yMax) {
        zeroRect(cbox);
    }
}
export class OutlineCache {
    // Keyed by faceUid * 0x10000 + glyphIndex; the bucket is matched on the remaining fields.
    glyphMap = new Map();
    drawingMap = new Map();
    // Keyed by the source outline id; the bucket is matched on the scale orders and border sizes.
    borderMap = new Map();
    lru = [];
    lruKind = [];
    stroker = new OutlineStroker();
    boxEntry;
    nextId = 1;
    maxEntries;
    maxPointsSeen = 256;
    scratch = new AssOutline(64, 64);
    borderScratch = new AssOutline(64, 64);
    hits = 0;
    misses = 0;
    drawingKernel = null;
    strokeKernel = null;
    constructor(maxEntries = DEFAULT_OUTLINE_MAX) {
        this.maxEntries = maxEntries;
        const box = new AssOutline(4, 4);
        box.addRect(0, 0, 64, 64);
        box.segments[3] = OUTLINE_LINE_SEGMENT | OUTLINE_CONTOUR_END;
        const cbox = { xMin: 0, yMin: 0, xMax: 64, yMax: 64 };
        this.boxEntry = {
            id: 0,
            valid: true,
            outline0: box,
            outline1: new AssOutline(0, 0),
            cbox,
            advance: 0,
            asc: 0,
            desc: 0,
            sizeBytes: 64,
            isSolid: false,
        };
    }
    get entries() {
        return this.lru.length;
    }
    /** @frameLoop */
    boxOutline() {
        return this.boxEntry;
    }
    clear() {
        this.glyphMap.clear();
        this.drawingMap.clear();
        this.borderMap.clear();
        this.lru.length = 0;
        this.lruKind.length = 0;
    }
    /** @frameLoop */
    getGlyph(faceUid, face, fontSize, faceIndex, glyphIndex, bold, italic, flags) {
        const key = faceUid * 0x10000 + glyphIndex;
        const bucket = this.glyphMap.get(key);
        if (bucket) {
            for (let i = 0; i < bucket.length; i++) {
                const e = bucket[i];
                if (e.fontSize === fontSize &&
                    e.faceIndex === faceIndex &&
                    e.bold === bold &&
                    e.italic === italic &&
                    e.flags === flags) {
                    this.hits++;
                    return e;
                }
            }
        }
        // frame-loop-ignore: cache miss builds the outline once
        return this.buildGlyph(key, face, fontSize, faceIndex, glyphIndex, bold, italic, flags);
    }
    static exactCopy(src) {
        const out = new AssOutline(src.nPoints, src.nSegments);
        out.pointsX.set(src.pointsX.subarray(0, src.nPoints));
        out.pointsY.set(src.pointsY.subarray(0, src.nPoints));
        out.segments.set(src.segments.subarray(0, src.nSegments));
        out.nPoints = src.nPoints;
        out.nSegments = src.nSegments;
        return out;
    }
    buildGlyph(key, face, fontSize, faceIndex, glyphIndex, bold, italic, flags) {
        const scratch = this.scratch;
        scratch.clear();
        const r = buildGlyphOutline(face, fontSize, glyphIndex, bold, italic, flags, scratch);
        const o0 = OutlineCache.exactCopy(scratch);
        scratch.clear();
        const o1 = new AssOutline(0, 0);
        const cbox = { xMin: 0, yMin: 0, xMax: 0, yMax: 0 };
        let asc = r.asc;
        let desc = r.desc;
        if (r.ok) {
            const m = libassAscDesc(face, realDimSize(face, fontSize));
            asc = m.asc;
            desc = m.desc;
            finalizeCbox(o0, o1, cbox);
        }
        if (o0.nPoints > this.maxPointsSeen)
            this.maxPointsSeen = o0.nPoints;
        const entry = {
            id: this.nextId++,
            valid: r.ok,
            outline0: o0,
            outline1: o1,
            cbox,
            advance: r.advance,
            asc,
            desc,
            sizeBytes: (o0.nPoints * 8 + o0.nSegments) | 0,
            isSolid: false,
            fontSize,
            faceIndex,
            bold,
            italic,
            flags,
        };
        const bucket = this.glyphMap.get(key);
        if (bucket)
            bucket.push(entry);
        else
            this.glyphMap.set(key, [entry]);
        this.track('g', key);
        return entry;
    }
    parseDrawing(text, outline, cbox) {
        const kernel = this.drawingKernel;
        const status = kernel ? kernel.parse(text) : -1;
        if (!kernel || status < 0)
            return parseAssDrawing(text, outline, cbox);
        outline.clear();
        outline.ensure(kernel.pointCount, kernel.segmentCount);
        kernel.copyOutline(outline.pointsX, outline.pointsY, outline.segments);
        outline.nPoints = kernel.pointCount;
        outline.nSegments = kernel.segmentCount;
        cbox.xMin = kernel.cbox[0];
        cbox.yMin = kernel.cbox[1];
        cbox.xMax = kernel.cbox[2];
        cbox.yMax = kernel.cbox[3];
        return status === 1;
    }
    getDrawing(text) {
        const existing = this.drawingMap.get(text);
        if (existing) {
            this.hits++;
            return existing;
        }
        const scratch = this.scratch;
        scratch.clear();
        const rawCbox = { xMin: 0, yMin: 0, xMax: 0, yMax: 0 };
        const ok = this.parseDrawing(text, scratch, rawCbox);
        const o0 = OutlineCache.exactCopy(scratch);
        scratch.clear();
        const o1 = new AssOutline(0, 0);
        const cbox = { xMin: 0, yMin: 0, xMax: 0, yMax: 0 };
        if (ok)
            finalizeCbox(o0, o1, cbox);
        if (o0.nPoints > this.maxPointsSeen)
            this.maxPointsSeen = o0.nPoints;
        const entry = {
            id: this.nextId++,
            valid: ok,
            outline0: o0,
            outline1: o1,
            cbox,
            advance: rawCbox.xMax - rawCbox.xMin,
            asc: rawCbox.yMax - rawCbox.yMin,
            desc: 0,
            sizeBytes: (o0.nPoints * 8 + o0.nSegments) | 0,
            isSolid: false,
        };
        this.drawingMap.set(text, entry);
        this.track('d', text);
        return entry;
    }
    /** @frameLoop */
    getBorder(src, borderX, borderY, scaleOrdX, scaleOrdY) {
        if (!borderX && !borderY)
            return undefined;
        if (!src.outline0.nPoints)
            return undefined;
        const bucket = this.borderMap.get(src.id);
        if (bucket) {
            for (let i = 0; i < bucket.length; i++) {
                const e = bucket[i];
                if (e.scaleOrdX === scaleOrdX &&
                    e.scaleOrdY === scaleOrdY &&
                    e.borderX === borderX &&
                    e.borderY === borderY) {
                    this.hits++;
                    return e;
                }
            }
        }
        // frame-loop-ignore: cache miss builds the border once
        return this.buildBorder(src, borderX, borderY, scaleOrdX, scaleOrdY);
    }
    stroke(o0, o1, path, xBorder, yBorder) {
        const kernel = this.strokeKernel;
        const status = kernel
            ? kernel.stroke(path.pointsX, path.pointsY, path.segments, path.nPoints, path.nSegments, xBorder, yBorder, STROKER_PRECISION)
            : -1;
        if (!kernel || status < 0) {
            return this.stroker.stroke(o0, o1, path, xBorder, yBorder, STROKER_PRECISION);
        }
        o0.clear();
        o1.clear();
        if (status === 0)
            return false;
        const c = kernel.counts;
        o0.allocateExact(c[0], c[1]);
        o1.allocateExact(c[2], c[3]);
        kernel.copyOutlines(o0.pointsX, o0.pointsY, o0.segments, o1.pointsX, o1.pointsY, o1.segments);
        o0.nPoints = c[0];
        o0.nSegments = c[1];
        o1.nPoints = c[2];
        o1.nSegments = c[3];
        return true;
    }
    buildBorder(src, borderX, borderY, scaleOrdX, scaleOrdY) {
        const scaled = this.borderScratch;
        scaled.ensure(src.outline0.nPoints, src.outline0.nSegments);
        // the kernel path sizes both outlines from its counts
        const initial = this.strokeKernel ? 0 : 2;
        const o0 = new AssOutline(src.outline0.nPoints * initial, src.outline0.nSegments * initial);
        const o1 = new AssOutline(src.outline0.nPoints * initial, src.outline0.nSegments * initial);
        const cbox = { xMin: 0, yMin: 0, xMax: 0, yMax: 0 };
        let ok = scaled.scalePow2From(src.outline0, scaleOrdX, scaleOrdY);
        if (ok) {
            ok = this.stroke(o0, o1, scaled, borderX * STROKER_PRECISION, borderY * STROKER_PRECISION);
        }
        if (ok) {
            finalizeCbox(o0, o1, cbox);
        }
        else {
            o0.clear();
            o1.clear();
        }
        const maxPts = Math.max(o0.nPoints, o1.nPoints);
        if (maxPts > this.maxPointsSeen)
            this.maxPointsSeen = maxPts;
        const entry = {
            id: this.nextId++,
            valid: ok,
            outline0: o0,
            outline1: o1,
            cbox,
            advance: 0,
            asc: 0,
            desc: 0,
            sizeBytes: ((o0.nPoints + o1.nPoints) * 8 + o0.nSegments + o1.nSegments) | 0,
            isSolid: false,
            scaleOrdX,
            scaleOrdY,
            borderX,
            borderY,
        };
        const bucket = this.borderMap.get(src.id);
        if (bucket)
            bucket.push(entry);
        else
            this.borderMap.set(src.id, [entry]);
        this.track('b', src.id);
        return entry;
    }
    track(kind, key) {
        this.misses++;
        this.lru.push(key);
        this.lruKind.push(kind);
        while (this.lru.length > this.maxEntries) {
            const oldKey = this.lru.shift();
            const oldKind = this.lruKind.shift();
            if (oldKind === 'g') {
                // Glyph buckets fill in insertion order, so the oldest entry is first.
                const bucket = this.glyphMap.get(oldKey);
                if (bucket && bucket.length > 1)
                    bucket.shift();
                else
                    this.glyphMap.delete(oldKey);
            }
            else if (oldKind === 'd')
                this.drawingMap.delete(oldKey);
            else {
                const bucket = this.borderMap.get(oldKey);
                if (bucket && bucket.length > 1)
                    bucket.shift();
                else
                    this.borderMap.delete(oldKey);
            }
        }
    }
}
