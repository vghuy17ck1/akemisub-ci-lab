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
/** A ready parked worker made by the same `key` (the `createWorker` function), or undefined. */
export declare function takeParkedWorker(key: unknown): RoutedWorker | undefined;
/** Whether the park holds the worker, for the tests of the packages. */
export declare function isParkedWorker(worker: WorkerLike): boolean;
/**
 * Keeps a worker. `ready` is false for one that has not answered `destroyed` yet: it counts toward
 * the bound but is not given out until it answers. With two parked, the oldest ready worker is
 * ended to make room. When none is ready, a ready worker takes the place of the oldest one, which
 * may never answer, and a worker that is not ready is not kept (false).
 */
export declare function parkWorker(key: unknown, routed: RoutedWorker, ready: boolean): boolean;
/** Ends the parked workers. Ending a worker right after a stream detaches can end the page on WebKit. */
export declare function endParkedWorkers(): void;
