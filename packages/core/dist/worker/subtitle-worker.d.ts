import type { KernelHost } from '../kernels/kernel-host.js';
import type { RasterPool } from '../raster/pool-jobs.js';
import { EventDispatcher } from './event-dispatcher.js';
import type { FrameSink } from './frame-sink.js';
import type { FromWorker, ToWorker, WorkerErrorData, WorkerFontInput, WorkerInit } from './protocol.js';
export type PostToMain = (message: FromWorker) => void;
type LayoutRasterPool = RasterPool & {
    destroy?(): void;
    completed?: number;
    drawn?: number;
    warm?(): void;
    readonly warmWhenIdle?: boolean;
    readonly warmed?: boolean;
};
/** An error in the shape that structured clone keeps. */
export declare function errorData(error: unknown): WorkerErrorData;
export declare class SubtitleWorker {
    private static readonly AHEAD_FRACTION;
    private static readonly PREPARE_FRACTION;
    private readonly tracks;
    private current;
    private shown;
    private frameRequest;
    private readonly jobs;
    private running;
    private fontsDirty;
    private lastSeq;
    private lastTimeMs;
    private aheadTrack;
    private aheadTimeMs;
    private aheadPlan;
    private aheadGeneration;
    private predictedMs;
    private lastRequestAt;
    private requestGapMs;
    private aheadTrusted;
    private frameStepMs;
    private frameGapMs;
    private frameStartedAt;
    private prepareTrack;
    private preparePosition;
    private prepareFromMs;
    private fontsReadyFromMs;
    private fontsReadyToMs;
    private width;
    private height;
    private storageWidth;
    private storageHeight;
    private prefetchFrom;
    private prefetchTo;
    private destroyed;
    private rendererSettings;
    private colorSpace;
    private cues;
    private shownCues;
    private pendingEntered;
    private pendingExited;
    private warmUpRunning;
    private warmUpStopped;
    private warmedWithText;
    private warmUpResume;
    /** Frames the built-in warm-up sample has drawn. */
    warmUpFrames: number;
    private nextCall;
    private readonly calls;
    private readonly settings;
    private readonly sink;
    private readonly post;
    private readonly fonts;
    private readonly shapers;
    private readonly rasterPool;
    private gpuFilters;
    /** Draws events in the raster workers, or null. */
    readonly helpers: EventDispatcher | null;
    private readonly helperCounts;
    /** The WebAssembly kernels of this worker, null when the page did not enable them. */
    readonly kernels: KernelHost | null;
    /** Kernel memory for mask buffers, null without kernels or when the module cannot set it aside. */
    private readonly maskRegion;
    private constructor();
    private static reserveRegion;
    /**
     * `sink` may still be on its way: the catalog and `files` load while it is made. Failed fonts
     * are reported and skipped, as with a `fonts` message.
     */
    static create(settings: WorkerInit, sink: FrameSink | Promise<FrameSink>, post: PostToMain, rasterPool?: LayoutRasterPool | null, kernels?: Promise<KernelHost | null>, files?: readonly WorkerFontInput[] | Promise<readonly WorkerFontInput[]>, unpackFont?: (data: Uint8Array) => Promise<Uint8Array | null>): Promise<SubtitleWorker>;
    private static createFonts;
    /** Handles a message after `init`. Never throws: failures are posted as `error` messages. */
    handle(message: ToWorker): void;
    /** Runs `work` between two jobs, when no frame is being made. */
    between(work: () => void): Promise<void>;
    /** The sink draws with another device now. */
    deviceChanged(): void;
    /**
     * Draws a short built-in sample on a throwaway renderer, in slices, while the worker is idle.
     * It stops for good when a track is loaded or selected or a frame is asked for, and does not
     * run with `warmUp: false`. It runs again when fonts arrive, if it had no font before.
     */
    warmUp(): void;
    private runWarmUp;
    private load;
    private unload;
    private select;
    private resize;
    private setStorage;
    private addFonts;
    private setShaper;
    private requestFrame;
    private redraw;
    private fontsArrived;
    private enqueue;
    private pump;
    private loop;
    private rasterJobs;
    private idleHelperStep;
    private warmPool;
    private drawAhead;
    private dropAhead;
    private drawFrame;
    private renderFrame;
    private gpuIdle;
    private matrixFor;
    private collectCues;
    private switchCues;
    private applySettings;
    /** Asks the page for something only it can do, like reading local fonts. */
    private call;
    private reply;
    /** @frameLoop */
    private prepareSlice;
    /** @frameLoop */
    private firstFrameMs;
    private waitForFonts;
    private prefetchAhead;
    private prefetch;
    private prefetchRest;
    private prefetchRange;
    private renderNow;
    private destroy;
}
export {};
