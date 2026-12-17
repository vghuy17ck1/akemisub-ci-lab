import type { FramePlan } from './frame-plan.js';
export type Canvas2dContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export declare class Canvas2dOutput {
    private readonly compositor;
    private readonly image;
    private x0;
    private y0;
    private x1;
    private y1;
    constructor(width: number, height: number);
    /** Draws the list on a canvas of the frame's size, replacing the previous frame. */
    present(ctx: Canvas2dContext, list: FramePlan, matrix?: readonly number[]): void;
}
