import type { KernelReport, WorkerKernelInit } from '../kernels/kernel-types.js';
import type { RasterPool } from '../raster/pool-jobs.js';
import type { FromRasterWorker, RasterJob, RasterResult, ToRasterWorker } from '../raster/raster-job.js';
import type { HelperReply, HelperRequest } from './event-protocol.js';
/** What the pool needs of a Worker, so tests can pass a stand-in. */
export interface RasterWorkerLike {
    postMessage(message: ToRasterWorker, transfer?: Transferable[]): void;
    addEventListener(type: 'message', listener: (event: MessageEvent<FromRasterWorker>) => void): void;
    addEventListener(type: 'error' | 'messageerror', listener: (event: Event) => void): void;
    terminate(): void;
}
/** Raster workers of one layout worker. A worker that fails is not used again. */
export declare class WorkerRasterPool implements RasterPool {
    readonly size: number;
    private readonly create;
    private readonly slots;
    private destroyed;
    private inUse;
    /** Jobs that came back with a result. */
    completed: number;
    /** Event draws that came back from helpers. */
    drawn: number;
    private readonly kernels;
    private readonly onKernels;
    /** Makes no worker until `warm` or `start`, because an idle worker holds about 5 MB. */
    constructor(size: number, create: () => RasterWorkerLike, kernels?: {
        readonly init: WorkerKernelInit;
        readonly onReport: (report: KernelReport) => void;
    });
    /** True from `start` until `stop`. */
    get started(): boolean;
    /** True while the workers exist, whether or not they are in use. */
    get warmed(): boolean;
    /** Makes the workers without using them, so a later `start` finds them loaded. */
    warm(): void;
    start(): void;
    run(worker: number, job: RasterJob): Promise<RasterResult>;
    /** A message to a helper that draws events. */
    request(worker: number, message: HelperRequest, transfer: Transferable[]): Promise<HelperReply>;
    private send;
    /** Ends the workers. A later `start` makes new ones. */
    stop(): void;
    destroy(): void;
    private static glyphBuffers;
    private static kill;
}
