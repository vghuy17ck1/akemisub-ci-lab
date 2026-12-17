import type { FramePlan } from '../frame-plan.js';
import type { RenderCanvas, RenderDevice } from '../render-device.js';
import { type GpuAtlasOptions } from './gpu-atlas.js';
import { type AtlasStats } from './gpu-batcher.js';
export declare class WebGl2Device implements RenderDevice {
    readonly backend: "webgl2";
    private readonly canvas;
    private readonly gl;
    private readonly program;
    private built;
    private readonly vao;
    private readonly instanceBuffer;
    private readonly batcher;
    private uSize;
    private readonly copyBuffer;
    private readonly chunkLayers;
    private readonly chunks;
    private readonly chunkDepth;
    private readonly emptyChunk;
    private activeUnit;
    private fence;
    private nextFence;
    private instanceBytes;
    private rowLength;
    private staging;
    private width;
    private height;
    private lost;
    private lostCallback;
    private readonly onContextLost;
    /** Throws when the canvas has no WebGL2 context. Shaders that do not build lose it later. */
    constructor(canvas: RenderCanvas, limits?: Partial<GpuAtlasOptions>);
    /** Atlas counters since creation. */
    get atlasStats(): AtlasStats;
    resize(width: number, height: number): void;
    ready(): boolean;
    whenReady(limitMs: number): Promise<boolean>;
    present(plan: FramePlan, matrix?: readonly number[]): void;
    clear(): void;
    onLost(callback: (reason: string, permanent?: boolean) => void): void;
    destroy(): void;
    private use;
    private chunkLayer;
    private upload;
    private stageRun;
    private growStaging;
    private texUpload;
    private draw;
}
