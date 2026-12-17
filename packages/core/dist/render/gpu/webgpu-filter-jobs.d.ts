import type { CompositeEntry } from '../../raster/composite-cache.js';
import type { WebGpuUploads } from './webgpu-uploads.js';
/** The names of the pass kinds, in the order of `opPasses`. */
export declare const FILTER_OP_NAMES: readonly string[];
/** Where a filtered mask goes in the atlas buffer, as a byte offset. A `w` of 0 skips it. */
export declare class MaskTarget {
    w: number;
    h: number;
    offset: number;
}
/** The three filtered masks of a composite as bytes, for tests. */
export interface FilteredMasks {
    readonly bm: ReadbackMask | null;
    readonly bmO: ReadbackMask | null;
    readonly bmS: ReadbackMask | null;
}
export interface ReadbackMask {
    /** w x h bytes, no row padding. */
    readonly pixels: Uint8Array;
    readonly w: number;
    readonly h: number;
}
/** Counters of the work the jobs sent, for tests and measurements. */
export interface FilterJobStats {
    /** Passes planned, and compute dispatches made for them. */
    passes: number;
    dispatches: number;
    /** Invocations that cover a pixel of a pass, and invocations the dispatches started. */
    usefulThreads: number;
    startedThreads: number;
    batches: number;
}
export declare class WebGpuFilterJobs {
    private readonly device;
    private readonly uploads;
    private readonly computeLayout;
    private readonly pipelines;
    private readonly module;
    private readonly pipelineLayout;
    private compiling;
    private params;
    private readonly arenaLimitWords;
    private arena;
    private arenaWords;
    private computeGroup;
    /** Jobs run since creation. */
    runs: number;
    readonly stats: FilterJobStats;
    /** Passes sent since creation, by kind; the names are `FILTER_OP_NAMES`. */
    readonly opPasses: Int32Array<ArrayBuffer>;
    private stage;
    private inputWords;
    private planeTop;
    private readonly planes;
    private planeCount;
    private readonly raw;
    private readonly records;
    private readonly emitted;
    private readonly recordOp;
    private readonly recordLevel;
    private readonly recordGx;
    private readonly recordGy;
    private readonly recordKey;
    private readonly order;
    private readonly spare;
    private recordCount;
    private readonly groupFirst;
    private readonly groupCount;
    private readonly groupOp;
    private readonly groupX;
    private readonly groupY;
    private readonly paramData;
    private readonly offsets;
    private atlas;
    private unusedAtlas;
    private readonly storeTarget;
    private readonly gaussian;
    private readonly methodX;
    private readonly methodY;
    private readonly growth;
    /** `arenaLimit` is the most bytes the arena of planes grows to, `arenaStart` where it starts. */
    constructor(device: GPUDevice, arenaLimit?: number, arenaStart?: number, uploads?: WebGpuUploads | null);
    /**
     * Starts making the pipelines, in parallel: one after the other they hold up the first frame by
     * about 200 ms. The device calls it once the first frame can go out, so they do not compete with
     * the render pipeline.
     */
    startCompiling(): void;
    private makePipeline;
    /** Bytes of the arena now, for tests and measurements. */
    get arenaBytes(): number;
    /**
     * Plans the filter chain of `e`, and the packing of each mask with a target of size into the
     * atlas buffer. The commands go out with the batch, at `endBatch`. The composite's unfiltered
     * masks are taken from the CPU. False when the job needs more than the largest arena: nothing
     * is planned then and the caller needs the masks from the CPU.
     */
    run(e: CompositeEntry, atlas: GPUBuffer, bm: MaskTarget, bmO: MaskTarget, bmS: MaskTarget): boolean;
    /**
     * Sends the jobs `run` has planned since the last call. They go into `encoder` when it is given,
     * and the caller submits it before the frame draws. Otherwise they are submitted here.
     */
    endBatch(encoder?: GPUCommandEncoder): void;
    /** Runs the chain of `e` and reads the three masks back. For tests. */
    readFiltered(e: CompositeEntry): Promise<FilteredMasks>;
    destroy(): void;
    private makeArena;
    private scratchAtlas;
    private makeParams;
    private makeComputeGroup;
    private growArena;
    private resetBatch;
    private encodeCompute;
    private groupRecords;
    private sortByKey;
    private addOutput;
    private plane;
    private release;
    private encodeChain;
    private fixOutlineOrKeep;
    private uploadBitmap;
    private uploadPlane;
    private growStage;
    private filterMask;
    private gaussianBlur;
    private fixOutline;
    private shift;
    private shiftPass;
    private copy;
    private pass;
    private dispatch;
    private finishReadback;
}
