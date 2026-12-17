import type { FramePlan } from './frame-plan.js';
export declare class FrameCompositor {
    readonly width: number;
    readonly height: number;
    /** Premultiplied RGBA, row-major, starting transparent. */
    readonly pixels: Uint8ClampedArray;
    constructor(width: number, height: number);
    /** @frameLoop */
    clear(): void;
    /**
     * Blends every image over the current pixels. `matrix` converts the colors to the video's
     * matrix (see `colorConversion`); identity by default.
     *
     * @frameLoop
     */
    blend(list: FramePlan, matrix?: readonly number[]): void;
    /** Clears a rectangle, which must lie inside the frame. @frameLoop */
    clearRect(x: number, y: number, w: number, h: number): void;
    /**
     * Writes straight (non-premultiplied) RGBA, the format of `ImageData`, for a rectangle of the
     * frame. `out` has the frame's size.
     *
     * @frameLoop
     */
    toStraight(out: Uint8ClampedArray, x?: number, y?: number, w?: number, h?: number): void;
}
