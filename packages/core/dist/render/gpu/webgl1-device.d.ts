import type { FramePlan } from '../frame-plan.js';
import type { RenderCanvas, RenderDevice } from '../render-device.js';
import { type AtlasStats } from './gpu-batcher.js';
export declare class WebGl1Device implements RenderDevice {
    readonly backend: "webgl1";
    private readonly canvas;
    private readonly gl;
    private readonly program;
    private built;
    private readonly vertexBuffer;
    private readonly atlas;
    private readonly batcher;
    private uSize;
    private readonly aPos;
    private readonly aUv;
    private readonly aColor;
    private vertices;
    private vertexBytes;
    private staging;
    private width;
    private height;
    private lost;
    private lostCallback;
    private readonly onContextLost;
    /** Throws when the canvas has no WebGL context. Shaders that do not build lose it later. */
    constructor(canvas: RenderCanvas);
    /** Atlas counters since creation. */
    get atlasStats(): AtlasStats;
    resize(width: number, height: number): void;
    /** Blocks until the GPU has finished. WebGL1 has no fences, so this is only for measurements. */
    waitIdle(): void;
    present(plan: FramePlan, matrix?: readonly number[]): void;
    clear(): void;
    onLost(callback: (reason: string, permanent?: boolean) => void): void;
    destroy(): void;
    private use;
    private upload;
    private draw;
}
