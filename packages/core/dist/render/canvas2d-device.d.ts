import type { FramePlan } from './frame-plan.js';
import type { RenderCanvas, RenderDevice } from './render-device.js';
export declare class Canvas2dDevice implements RenderDevice {
    readonly backend: "canvas2d";
    private readonly canvas;
    private output;
    private ctx;
    constructor(canvas: RenderCanvas);
    resize(width: number, height: number): void;
    present(plan: FramePlan, matrix?: readonly number[]): void;
    clear(): void;
    onLost(): void;
    destroy(): void;
    private context;
}
