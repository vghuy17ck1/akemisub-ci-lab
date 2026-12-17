import type { FromRasterWorker, ToRasterWorker } from '../raster/raster-job.js';
import type { RasterWorkerLike } from './raster-worker-pool.js';
/** A raster worker made by the page: a `Worker`, or a stand-in in tests. */
export interface RasterWorkerHandle {
    postMessage(message: ToRasterWorker, transfer: Transferable[]): void;
    addEventListener(type: 'error' | 'messageerror', listener: (event: Event) => void): void;
    terminate(): void;
}
/** The layout worker's end of the port, used by the raster pool like a `Worker`. */
export declare class PortRasterWorker implements RasterWorkerLike {
    private readonly port;
    private readonly failures;
    private failed;
    constructor(port: MessagePort);
    postMessage(message: ToRasterWorker, transfer?: Transferable[]): void;
    addEventListener(type: 'message', listener: (event: MessageEvent<FromRasterWorker>) => void): void;
    addEventListener(type: 'error' | 'messageerror', listener: (event: Event) => void): void;
    /** The page saw the raster worker fail, which this end of the port cannot see. */
    fail(): void;
    terminate(): void;
}
