import type { BitmapEntry } from './bitmap-cache.js';
import type { CompositeCache, CompositeEntry } from './composite-cache.js';
import { type RasterJob, type RasterResult } from './raster-job.js';
/** Runs jobs somewhere else. Output does not depend on which worker runs a job. */
export interface RasterPool {
    readonly size: number;
    /** True once the workers exist. Until then the layout thread makes every mask. */
    readonly started: boolean;
    /** Starts the workers. Jobs sent before they finish loading wait for them. */
    start(): void;
    /** Rejects when the job cannot be run, the caller then makes the masks itself. */
    run(worker: number, job: RasterJob): Promise<RasterResult>;
}
/** Misses in one frame that start a lazy pool: below this a job costs more than it saves. */
export declare const POOL_START_COMPOSITES = 16;
/** The jobs of one frame and what is needed to store their results. */
export declare class FrameJobs {
    readonly jobs: RasterJob[];
    /** Per job: the composite entries and the glyph entries, by job index. */
    readonly entries: CompositeEntry[][];
    readonly glyphs: Map<number, BitmapEntry>[];
    private static lastJobId;
    static nextJobId(): number;
}
export declare const POOL_MIN_AREA = 160000;
export declare const POOL_MIN_AREA_KERNELS = 8000000;
export declare const POOL_START_RASTER_MS = 16;
export declare const POOL_MIN_JOB_POINTS = 90000;
/** Glyph pixels of the waiting composites from index `from`, the work a pool would take. @frameLoop */
export declare function waitingArea(composites: CompositeCache, from: number): number;
export declare const POOL_CHUNK_AREA = 500000;
/** Splits the waiting composites from index `from` over `workers` jobs by size. Empty jobs are left out. */
export declare function buildJobs(composites: CompositeCache, tileOrder: 4 | 5, workers: number, from: number): FrameJobs;
/** Stores the result of job `j`: glyph pixels into the bitmap cache, masks into the composites. */
export declare function applyResult(composites: CompositeCache, frame: FrameJobs, j: number, result: RasterResult): void;
