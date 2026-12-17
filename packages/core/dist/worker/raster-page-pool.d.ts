import type { KernelReport, WorkerKernelInit } from '../kernels/kernel-types.js';
import type { RasterPool } from '../raster/pool-jobs.js';
import type { RasterJob, RasterResult } from '../raster/raster-job.js';
import type { HelperReply, HelperRequest } from './event-protocol.js';
export declare class PageRasterPool implements RasterPool {
    readonly size: number;
    private readonly askPage;
    private readonly tellPageToStop;
    private readonly kernels;
    private readonly onKernels;
    private inner;
    private workers;
    private requested;
    private inUse;
    private awaitingPorts;
    private staleReplies;
    private destroyed;
    constructor(size: number, request: (count: number) => void, stopWorkers: () => void, kernels: WorkerKernelInit | undefined, onKernels: (report: KernelReport) => void);
    /** False until `start` is called and the page has sent the ports, and for good when it could not make the workers. */
    get started(): boolean;
    /** The page makes the workers, so asking for them does not hold this worker up. */
    readonly warmWhenIdle = true;
    /** True once the page was asked for workers, until `stop`. */
    get warmed(): boolean;
    get completed(): number;
    get drawn(): number;
    /** Asks the page for the workers, once, and goes on without them. */
    warm(): void;
    /** Uses the workers once their ports arrive. Until then the caller makes every mask. */
    start(): void;
    /** Ends the workers. A later `warm` asks the page for new ones. */
    stop(): void;
    /** The page's answer: a port per worker, or none when it could not make them. */
    connect(ports: readonly MessagePort[]): void;
    /** The page saw the worker with this index fail. */
    fail(index: number): void;
    run(worker: number, job: RasterJob): Promise<RasterResult>;
    request(worker: number, message: HelperRequest, transfer: Transferable[]): Promise<HelperReply>;
    destroy(): void;
}
