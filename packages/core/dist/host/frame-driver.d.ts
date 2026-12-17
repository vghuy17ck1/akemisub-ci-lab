/** The members of an HTMLVideoElement the driver uses. */
export interface DrivenVideo extends EventTarget {
    readonly currentTime: number;
    readonly paused?: boolean;
    requestVideoFrameCallback?: (callback: (now: number, metadata: {
        mediaTime: number;
    }) => void) => number;
    cancelVideoFrameCallback?: (handle: number) => void;
}
/** Called with the media time in whole milliseconds, and the time of the next frame when it is known. */
export type FrameListener = (mediaMs: number, nextMs: number) => void;
/**
 * Whole milliseconds of a time in seconds, without losing a millisecond to float error.
 * @frameLoop
 */
export declare function toMediaMs(seconds: number): number;
export declare class FrameDriver {
    private readonly video;
    private readonly listeners;
    private readonly minIntervalMs;
    private handle;
    private running;
    private lastMs;
    private readonly predictor;
    private readonly onEvent;
    private readonly onVideoFrame;
    private readonly onAnimationFrame;
    /** `targetFps` limits the reports while playing, 0 or undefined reports every frame. */
    constructor(video: DrivenVideo, targetFps?: number);
    /** Adds a listener, and starts the driver with the first one. Returns a function that removes it. */
    onFrame(listener: FrameListener): () => void;
    /** Reports a time the caller knows, like the timestamp of a decoded frame. */
    reportMs(mediaMs: number): void;
    /** Reports the current time now, for a seek, a pause or a change the app made. */
    requestNow(): void;
    /** Stops for good and drops the listeners. */
    destroy(): void;
    private start;
    private stop;
    /** @frameLoop */
    private presented;
    /** @frameLoop */
    private paced;
    /** @frameLoop */
    private report;
    /** @frameLoop */
    private schedule;
}
