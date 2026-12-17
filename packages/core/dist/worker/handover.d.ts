import type { RenderDeviceChoice } from '../render/create-render-device.js';
import type { FramePlan } from '../render/frame-plan.js';
import type { FrameSink, RenderDevice } from '../render/render-device.js';
import type { FromWorker } from './protocol.js';
import type { SubtitleWorker } from './subtitle-worker.js';
/** The sink of the renderer while there are two devices. */
export declare class HandoverSink implements FrameSink {
    private front;
    private coming;
    private plan;
    private matrix;
    private width;
    private height;
    private filterCallback;
    private filters;
    /** Resolves with the first `present`. */
    readonly firstFrame: Promise<void>;
    private firstDrawn;
    constructor(first: RenderDevice);
    get drawsOwners(): boolean;
    /** True when there is a frame on the canvas. */
    get drawn(): boolean;
    resize(width: number, height: number): void;
    present(plan: FramePlan, matrix?: readonly number[]): void;
    clear(): void;
    ready(): boolean;
    whenReady(limitMs: number): Promise<boolean>;
    whenWarm(): Promise<void>;
    onFilterFailure(callback: (reason: string) => void): void;
    prepareFilters(): void;
    /** `device` draws the last frame and every one after it, beside the first device. */
    mirror(device: RenderDevice): void;
    /** Drops the first device for the one `mirror` took. */
    switchOver(): void;
    destroy(): void;
}
export declare class Handover {
    readonly sink: HandoverSink;
    private readonly post;
    private worker;
    private waiting;
    private kept;
    private stopped;
    private lost;
    private constructor();
    /** Null when the canvas takes no WebGL2, and the worker then waits for the main device. */
    static start(canvas: OffscreenCanvas, post: (message: FromWorker) => void): Handover | null;
    /**
     * Starts the device with `load` and moves to it. When it does not start, `auto` stays with WebGL2
     * and a named WebGPU reports the error.
     */
    finish(load: () => Promise<RenderDeviceChoice>, worker: SubtitleWorker, auto: boolean): Promise<void>;
    /** The worker is closing: no device starts after this, and one that did is destroyed. */
    stop(): void;
    /** The page shows the main canvas now. */
    shown(): void;
    private firstFrameShown;
    private switchOver;
    private keep;
}
