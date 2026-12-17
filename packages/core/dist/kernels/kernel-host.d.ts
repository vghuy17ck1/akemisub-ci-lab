import type { KernelHandle, KernelReport, WorkerKernelInit } from './kernel-types.js';
/** The kernels of one worker. Loading never throws: a failure is a fallback reason in `report`. */
export declare class KernelHost {
    readonly handle: KernelHandle | null;
    readonly report: KernelReport;
    private constructor();
    /** Imports the kernel module and compiles it once. Call it in a worker, never on the page. */
    static load(thread: 'layout' | 'raster', index: number, init: WorkerKernelInit): Promise<KernelHost>;
}
