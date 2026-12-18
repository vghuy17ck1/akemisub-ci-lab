import type { WorkerLike } from './worker-client.js';
export declare function endWorkerLater(worker: WorkerLike, video: EventTarget | undefined): void;
/** A video has data of its stream now, so the waiting workers can end. */
export declare function streamHasData(): void;
/**
 * Ends now the workers of destroyed engines that are waiting to end. Apps do not need it. Call it
 * while a video plays or when no video will attach soon: else WebKit can end the page.
 */
export declare function endIdleWorkers(): void;
