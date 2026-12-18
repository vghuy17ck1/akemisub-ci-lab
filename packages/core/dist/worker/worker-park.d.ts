import type { FromWorker } from './protocol.js';
import type { WorkerLike } from './worker-client.js';
/** Where the events of a worker go: to the client that owns the worker now. */
export interface WorkerRoute {
    message: ((data: FromWorker) => void) | undefined;
    failed: ((reason: string) => void) | undefined;
}
export interface RoutedWorker {
    readonly worker: WorkerLike;
    readonly route: WorkerRoute;
}
/** Listens to a new worker once, so a client that takes it later adds no listeners. */
export declare function routeWorker(worker: WorkerLike): RoutedWorker;
/** A parked worker made by the same `key` (the `createWorker` function), or undefined. */
export declare function takeParkedWorker(key: unknown): RoutedWorker | undefined;
/** Keeps a worker that reset itself. Returns false, and keeps nothing, when two are parked. */
export declare function parkWorker(key: unknown, routed: RoutedWorker): boolean;
/**
 * Ends the parked workers. A page that is done with subtitles can call it. On WebKit do not call
 * it while a stream is being detached or attached.
 */
export declare function endParkedWorkers(): void;
