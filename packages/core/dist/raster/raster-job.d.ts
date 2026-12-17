import type { KernelHost } from '../kernels/kernel-host.js';
import type { KernelReport, WorkerKernelInit } from '../kernels/kernel-types.js';
import type { HelperReply, HelperRequest } from '../worker/event-protocol.js';
import type { Lines } from './line-set.js';
/** The cached outlines of a mask and the matrix that shapes them, as a worker makes the lines. */
export interface OutlineJob {
    readonly x0: Int32Array;
    readonly y0: Int32Array;
    readonly segments0: Uint8Array;
    readonly x1: Int32Array;
    readonly y1: Int32Array;
    readonly segments1: Uint8Array;
    readonly matrix: Float64Array;
    readonly persp: boolean;
}
/** One glyph bitmap: its size and position, and its outline, its lines or its pixels. */
export interface GlyphJob {
    /** `BitmapEntry.id`, to store the pixels the worker made. */
    readonly id: number;
    readonly left: number;
    readonly top: number;
    readonly w: number;
    readonly h: number;
    readonly stride: number;
    /** Set when the worker shapes and fills the mask itself. */
    readonly outline: OutlineJob | null;
    /** Set when the pixels still have to be made. */
    readonly lines: Lines | null;
    /** Set when they exist already. A copy, since the cache keeps its own. */
    readonly pixels: Uint8Array<ArrayBuffer> | null;
}
export interface CompositeJob {
    /** Position in the frame's list of pending composites. */
    readonly index: number;
    readonly flags: number;
    readonly be: number;
    readonly blurX: number;
    readonly blurY: number;
    readonly shadowX: number;
    readonly shadowY: number;
    /** Per ref six ints: glyph index + 1 for the fill (0 for none), the same for the border, then posX, posY, posOX, posOY. */
    readonly refs: Int32Array;
}
export interface RasterJob {
    readonly type: 'job';
    readonly id: number;
    readonly tileOrder: 4 | 5;
    readonly glyphs: readonly GlyphJob[];
    readonly composites: readonly CompositeJob[];
}
export declare const JOB_REF_INTS = 6;
/** A finished mask. The buffer is transferred. */
export interface MaskResult {
    readonly left: number;
    readonly top: number;
    readonly w: number;
    readonly h: number;
    readonly stride: number;
    readonly buffer: ArrayBuffer;
}
export interface CompositeResult {
    readonly index: number;
    readonly bm: MaskResult;
    readonly bmO: MaskResult;
    readonly bmS: MaskResult;
}
/** Pixels of a glyph the worker scan converted, for the glyph cache. */
export interface GlyphResult {
    readonly id: number;
    readonly buffer: ArrayBuffer;
}
export interface RasterResult {
    readonly type: 'result';
    readonly id: number;
    readonly composites: readonly CompositeResult[];
    readonly glyphs: readonly GlyphResult[];
}
/** Sent once, before the first job, when the page enabled kernels. */
export interface RasterWorkerInit {
    readonly type: 'init';
    /** Position among the raster workers. */
    readonly index: number;
    readonly kernels: WorkerKernelInit;
}
/** Gives the worker a port to talk to the layout worker on, in place of its own message channel. */
export interface RasterWorkerConnect {
    readonly type: 'connect';
    readonly port: MessagePort;
}
export type ToRasterWorker = HelperRequest | RasterJob | RasterWorkerInit | RasterWorkerConnect | {
    readonly type: 'destroy';
};
export type FromRasterWorker = HelperReply | RasterResult | {
    readonly type: 'kernels';
    readonly report: KernelReport;
} | {
    readonly type: 'error';
    readonly id: number;
    readonly message: string;
};
/** Runs jobs. Holds the scratch a job needs, and no font and no cache. */
export declare class RasterJobRunner {
    private readonly rasterizers;
    private readonly builder;
    private readonly scratch0;
    private readonly scratch1;
    /** Set once the worker has loaded its kernels. */
    kernels: KernelHost | null;
    /** The result and the buffers to transfer with it. */
    run(job: RasterJob): {
        result: RasterResult;
        transfer: ArrayBuffer[];
    };
    private shapeAndFill;
    private static outlineOf;
    private rasterizer;
    private static owned;
    private static mask;
}
