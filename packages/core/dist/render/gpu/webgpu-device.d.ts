import type { FramePlan } from '../frame-plan.js';
import type { RenderCanvas, RenderDevice } from '../render-device.js';
import type { GpuAtlasOptions } from './gpu-atlas.js';
import { type AtlasStats } from './gpu-batcher.js';
import { type UploadOptions } from './webgpu-uploads.js';
/**
 * The one WebGPU factory entry: asks for a device, then builds the device. It asks for an adapter
 * too unless the caller already has one.
 */
export declare function createWebGpuDevice(canvas: RenderCanvas, limits?: Partial<GpuAtlasOptions>, given?: GPUAdapter, filterArenaLimit?: number, uploadOptions?: UploadOptions): Promise<WebGpuDevice>;
export declare class WebGpuDevice implements RenderDevice {
    readonly drawsOwners = true;
    readonly backend: "webgpu";
    private readonly canvas;
    private readonly device;
    private readonly context;
    private readonly pipeline;
    private readonly layout;
    private readonly frameBuffer;
    private readonly frameSize;
    private readonly batcher;
    private readonly jobs;
    private readonly uploads;
    private readonly warm;
    private readonly fillTarget;
    private readonly borderTarget;
    private readonly shadowTarget;
    private atlas;
    private atlasPages;
    private pending;
    private readonly unfinished;
    private readonly frameDone;
    private readonly queueFailed;
    private readonly colorAttachment;
    private readonly passDescriptor;
    private readonly commands;
    private bindGroup;
    private instanceBuffer;
    private instanceBytes;
    private width;
    private height;
    private lost;
    private closed;
    private lostCallback;
    private filterFailureCallback;
    constructor(canvas: RenderCanvas, gpu: GPU, device: GPUDevice, limits?: Partial<GpuAtlasOptions>, filterArenaLimit?: number, uploadOptions?: UploadOptions);
    /** Atlas counters since creation. */
    get atlasStats(): AtlasStats;
    /** Upload counters since creation: staging copies, fallbacks to writeBuffer, bytes held. */
    get uploadStats(): {
        ringAdds: number;
        fallbackAdds: number;
        writes: number;
        stagingBytes: number;
    };
    /** Filter jobs run since creation, for tests and measurements. */
    get filterJobCount(): number;
    resize(width: number, height: number): void;
    whenWarm(): Promise<void>;
    ready(): boolean;
    whenReady(limitMs: number): Promise<boolean>;
    present(plan: FramePlan, matrix?: readonly number[]): void;
    clear(): void;
    onLost(callback: (reason: string, permanent?: boolean) => void): void;
    onFilterFailure(callback: (reason: string) => void): void;
    prepareFilters(): void;
    private failFilters;
    destroy(): void;
    private ensureAtlas;
    private upload;
    private runJob;
    private writeMask;
    /** The bytes of the atlas buffer from `offset`, for tests. */
    readAtlas(offset: number, length: number): Promise<Uint8Array>;
    private submit;
}
