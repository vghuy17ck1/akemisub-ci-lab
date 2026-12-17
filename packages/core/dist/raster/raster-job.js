// The messages between the layout thread and a raster worker, and the work a raster worker does.
// A job holds the pending composites of one frame: glyph lines to scan convert (or glyph pixels
// that already exist) and the filter and positions of each composite. The result holds the
// finished masks. Raster workers keep nothing between jobs.
import { AkemiSubError } from '../errors/akemisub-error.js';
import { AssOutline } from '../geometry/outline.js';
import { Bitmap } from './bitmap.js';
import { CompositeBuilder } from './composite-builder.js';
import { CompositeEntry, FilterDesc } from './composite-cache.js';
import { fillBitmap, shapeSource } from './outline-to-bitmap.js';
import { Rasterizer } from './rasterizer.js';
export const JOB_REF_INTS = 6;
/** Runs jobs. Holds the scratch a job needs, and no font and no cache. */
export class RasterJobRunner {
    rasterizers = new Map();
    builder = new CompositeBuilder();
    scratch0 = new AssOutline();
    scratch1 = new AssOutline();
    /** Set once the worker has loaded its kernels. */
    kernels = null;
    /** The result and the buffers to transfer with it. */
    run(job) {
        this.builder.setBlurKernel(this.kernels?.handle?.blurKernel?.() ?? null);
        this.builder.setMaskKernel(this.kernels?.handle?.maskKernel?.() ?? null);
        const rst = this.rasterizer(job.tileOrder);
        const transfer = [];
        const bitmaps = [];
        const glyphs = [];
        for (const g of job.glyphs) {
            const bitmap = new Bitmap();
            bitmap.left = g.left;
            bitmap.top = g.top;
            bitmap.w = g.w;
            bitmap.h = g.h;
            bitmap.stride = g.stride;
            if (g.pixels) {
                bitmap.buffer = g.pixels;
            }
            else if (g.outline) {
                this.shapeAndFill(rst, g, bitmap);
                glyphs.push({ id: g.id, buffer: RasterJobRunner.owned(bitmap.buffer) });
            }
            else if (g.lines) {
                rst.restoreLines(g.lines);
                fillBitmap(rst, bitmap);
                glyphs.push({ id: g.id, buffer: RasterJobRunner.owned(bitmap.buffer) });
            }
            bitmaps.push({ bitmap });
        }
        const composites = [];
        for (const c of job.composites) {
            const filter = new FilterDesc();
            filter.flags = c.flags;
            filter.be = c.be;
            filter.blurX = c.blurX;
            filter.blurY = c.blurY;
            filter.shadowX = c.shadowX;
            filter.shadowY = c.shadowY;
            const entry = new CompositeEntry(0, filter, c.refs);
            const n = c.refs.length / JOB_REF_INTS;
            const bm = [];
            const bmO = [];
            const posX = new Int32Array(n);
            const posY = new Int32Array(n);
            const posOX = new Int32Array(n);
            const posOY = new Int32Array(n);
            for (let i = 0; i < n; i++) {
                const k = JOB_REF_INTS * i;
                bm.push(bitmaps[c.refs[k] - 1] ?? null);
                bmO.push(bitmaps[c.refs[k + 1] - 1] ?? null);
                posX[i] = c.refs[k + 2];
                posY[i] = c.refs[k + 3];
                posOX[i] = c.refs[k + 4];
                posOY[i] = c.refs[k + 5];
            }
            this.builder.build(entry, { bm, bmO, posX, posY, posOX, posOY }, 0, n);
            composites.push({
                index: c.index,
                bm: RasterJobRunner.mask(entry.bm, transfer),
                bmO: RasterJobRunner.mask(entry.bmO, transfer),
                bmS: RasterJobRunner.mask(entry.bmS, transfer),
            });
        }
        for (const g of glyphs)
            transfer.push(g.buffer);
        return { result: { type: 'result', id: job.id, composites, glyphs }, transfer };
    }
    // The layout thread sized the mask from the same outline, so a different size is a broken job.
    shapeAndFill(rst, g, bitmap) {
        const o = g.outline;
        const shaped = shapeSource(rst, bitmap, RasterJobRunner.outlineOf(o.x0, o.y0, o.segments0), RasterJobRunner.outlineOf(o.x1, o.y1, o.segments1), o.matrix, o.persp, this.scratch0, this.scratch1);
        if (!shaped ||
            bitmap.w !== g.w ||
            bitmap.h !== g.h ||
            bitmap.left !== g.left ||
            bitmap.top !== g.top ||
            bitmap.stride !== g.stride) {
            throw new AkemiSubError('invalid-state', 'a raster job outline gave another mask size');
        }
        fillBitmap(rst, bitmap);
    }
    static outlineOf(x, y, segments) {
        const outline = new AssOutline(0, 0);
        outline.pointsX = x;
        outline.pointsY = y;
        outline.segments = segments;
        outline.nPoints = x.length;
        outline.nSegments = segments.length;
        return outline;
    }
    rasterizer(order) {
        let rst = this.rasterizers.get(order);
        if (!rst) {
            rst = new Rasterizer(order, undefined, this.kernels?.handle?.fillKernel?.(order) ?? null);
            this.rasterizers.set(order, rst);
        }
        return rst;
    }
    // A view of a larger buffer, like a block of the kernel memory, would send that whole memory away.
    static owned(view) {
        // an empty bitmap shares one view, which cannot go in a transfer list twice
        if (view.length === 0)
            return new ArrayBuffer(0);
        if (view.byteLength !== view.buffer.byteLength) {
            throw new AkemiSubError('invalid-state', 'a raster result is a view of a larger buffer');
        }
        return view.buffer;
    }
    static mask(bm, transfer) {
        const buffer = RasterJobRunner.owned(bm.buffer);
        transfer.push(buffer);
        return { left: bm.left, top: bm.top, w: bm.w, h: bm.h, stride: bm.stride, buffer };
    }
}
