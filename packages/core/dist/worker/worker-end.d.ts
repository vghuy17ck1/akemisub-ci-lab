import type { WorkerLike } from './worker-client.js';
export declare function endWorkerLater(worker: WorkerLike, video: EventTarget | undefined): void;
/** A video of the page has data of its stream, so the waiting workers can end soon. */
export declare function streamHasData(): void;
/**
 * Ends now the workers of destroyed engines that are waiting to end. Apps do not need it. On WebKit,
 * ending a worker right after a stream detaches can end the page.
 */
export declare function endIdleWorkers(): void;
