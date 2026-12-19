// Turns the composites of a frame that still wait for masks into jobs for a raster pool, and
// stores the results. Glyph bitmaps stay in the layout thread's cache, the only glyph cache.
import { Bitmap } from './bitmap.js';
import { LineSet, PackedLineSet } from './line-set.js';
import { JOB_REF_INTS, } from './raster-job.js';
/** Misses in one frame that start a lazy pool: below this a job costs more than it saves. */
export const POOL_START_COMPOSITES = 16;
/** The jobs of one frame and what is needed to store their results. */
export class FrameJobs {
    jobs = [];
    /** Per job: the composite entries and the glyph entries, by job index. */
    entries = [];
    glyphs = [];
    static lastJobId = 0;
    static nextJobId() {
        return ++FrameJobs.lastJobId;
    }
}
// Below this many glyph pixels in a frame the layout thread makes the masks itself: sending the
// jobs and waiting costs about as much as it saves. Measured at 1920x1080: the break-even is a
// local raster time of about 4 ms, which is 25 to 75 ns per pixel in TS and 4 to 20 in wasm.
export const POOL_MIN_AREA = 160_000;
// With kernels the pool cost more CPU than it saved up to here (big-21, 01, 08: same frame time).
export const POOL_MIN_AREA_KERNELS = 8_000_000;
// With the fill kernel the work of a mask follows its outline points (about 45 ns per point for the
// shape and fill, measured on big-22), not its pixels. A fused frame that spent this long making
// masks, with POOL_START_COMPOSITES misses, starts the pool.
export const POOL_START_RASTER_MS = 16;
// Outline points a frame must leave for the pool, about 4 ms of shape and fill on one thread.
export const POOL_MIN_JOB_POINTS = 90_000;
/** Glyph pixels of the waiting composites from index `from`, the work a pool would take. @frameLoop */
export function waitingArea(composites, from) {
    let area = 0;
    const list = composites.waitingEntries;
    for (let i = from; i < list.length; i++)
        area += cost(list[i]);
    return area;
}
// Glyph pixels that wait during layout before a chunk of jobs is sent, so the workers start while
// the layout goes on. Only frames that reach POOL_MIN_AREA send chunks.
export const POOL_CHUNK_AREA = 500_000;
/** Splits the waiting composites from index `from` over `workers` jobs by size. Empty jobs are left out. */
export function buildJobs(composites, tileOrder, workers, from) {
    const out = new FrameJobs();
    const jobComposites = [];
    const glyphIndex = [];
    const glyphJobs = [];
    for (let w = 0; w < workers; w++) {
        jobComposites.push([]);
        glyphIndex.push(new Map());
        glyphJobs.push([]);
        out.entries.push([]);
        out.glyphs.push(new Map());
    }
    const load = new Float64Array(workers);
    // Largest first, each to the least loaded worker, so the jobs finish together
    const waiting = composites.waitingEntries.slice(from).sort((x, y) => cost(y) - cost(x));
    for (const e of waiting) {
        const refs = e.pending;
        if (!refs)
            continue;
        let w = 0;
        for (let k = 1; k < workers; k++)
            if (load[k] < load[w])
                w = k;
        load[w] = load[w] + cost(e);
        const index = glyphIndex[w];
        const list = glyphJobs[w];
        const add = (g) => {
            if (!g)
                return 0;
            let i = index.get(g);
            if (i === undefined) {
                list.push(glyphJob(g));
                i = list.length;
                index.set(g, i);
                out.glyphs[w].set(g.id, g);
            }
            return i;
        };
        const ints = new Int32Array(JOB_REF_INTS * refs.length);
        for (let i = 0; i < refs.length; i++) {
            const k = JOB_REF_INTS * i;
            ints[k] = add(refs.bm[i] ?? null);
            ints[k + 1] = add(refs.bmO[i] ?? null);
            ints[k + 2] = refs.posX[i];
            ints[k + 3] = refs.posY[i];
            ints[k + 4] = refs.posOX[i];
            ints[k + 5] = refs.posOY[i];
        }
        const mine = out.entries[w];
        jobComposites[w].push({
            index: mine.length,
            flags: e.flags,
            be: e.be,
            blurX: e.blurX,
            blurY: e.blurY,
            shadowX: e.shadowX,
            shadowY: e.shadowY,
            refs: ints,
        });
        mine.push(e);
    }
    const jobs = [];
    const keptEntries = [];
    const keptGlyphs = [];
    for (let w = 0; w < workers; w++) {
        const c = jobComposites[w];
        if (c.length === 0)
            continue;
        jobs.push({
            type: 'job',
            id: FrameJobs.nextJobId(),
            tileOrder,
            glyphs: glyphJobs[w],
            composites: c,
        });
        keptEntries.push(out.entries[w]);
        keptGlyphs.push(out.glyphs[w]);
    }
    out.jobs.push(...jobs);
    out.entries.length = 0;
    out.entries.push(...keptEntries);
    out.glyphs.length = 0;
    out.glyphs.push(...keptGlyphs);
    return out;
}
function glyphJob(g) {
    const bm = g.bitmap;
    const used = bm.stride * bm.h;
    const lines = g.lines;
    const source = g.source;
    return {
        id: g.id,
        left: bm.left,
        top: bm.top,
        w: bm.w,
        h: bm.h,
        stride: bm.stride,
        outline: source && jobOutline(source),
        lines: lines && jobLines(lines),
        // a copy, since the cache keeps its own pixels
        pixels: lines || source || bm.w === 0 ? null : bm.buffer.slice(0, used),
    };
}
// Copies the job owns, so they can be transferred. The cache keeps its outlines.
function jobOutline(s) {
    const { outline0: a, outline1: b } = s;
    return {
        x0: a.pointsX.slice(0, a.nPoints),
        y0: a.pointsY.slice(0, a.nPoints),
        segments0: a.segments.slice(0, a.nSegments),
        x1: b.pointsX.slice(0, b.nPoints),
        y1: b.pointsY.slice(0, b.nPoints),
        segments1: b.segments.slice(0, b.nSegments),
        matrix: s.matrix.slice(),
        persp: s.persp,
    };
}
// A copy the job owns, so it can be transferred. The cache keeps its lines for a job that fails.
function jobLines(lines) {
    const bbox = [lines.bboxXMin, lines.bboxYMin, lines.bboxXMax, lines.bboxYMax];
    if (lines.kind === 'packed') {
        return new PackedLineSet(lines.count, lines.first, bbox, lines.buffer.slice(0));
    }
    return new LineSet(lines.count, lines.first, bbox, lines.c.slice(), lines.v.slice());
}
/** Stores the result of job `j`: glyph pixels into the bitmap cache, masks into the composites. */
export function applyResult(composites, frame, j, result) {
    const glyphs = frame.glyphs[j];
    for (const g of result.glyphs) {
        const entry = glyphs.get(g.id);
        // a glyph shared by composites on two workers comes back twice, the first copy wins
        if (!entry || (!entry.lines && !entry.source))
            continue;
        entry.bitmap.buffer = new Uint8Array(g.buffer);
        entry.lines = null;
        entry.source = null;
    }
    const entries = frame.entries[j];
    for (const c of result.composites) {
        const e = entries[c.index];
        setMask(e.bm, c.bm);
        setMask(e.bmO, c.bmO);
        setMask(e.bmS, c.bmS);
        composites.settle(e);
    }
}
function setMask(bm, r) {
    if (bm === Bitmap.NONE)
        return;
    bm.left = r.left;
    bm.top = r.top;
    bm.w = r.w;
    bm.h = r.h;
    bm.stride = r.stride;
    bm.buffer = new Uint8Array(r.buffer);
}
// Glyph bitmap pixels of the composite, which tracks the scan conversion and blur time
/** @frameLoop */
function cost(e) {
    const refs = e.pending;
    if (!refs)
        return 0;
    let area = 0;
    for (let i = 0; i < refs.bm.length; i++) {
        const a = refs.bm[i]?.bitmap;
        const b = refs.bmO[i]?.bitmap;
        if (a)
            area += a.w * a.h;
        if (b)
            area += b.w * b.h;
    }
    return area;
}
