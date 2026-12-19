import type { CpuRenderer } from '../render/cpu-renderer.js';
export declare class CostPass {
    readonly renderer: CpuRenderer;
    private readonly cost;
    private diff;
    private nextEvent;
    private nextFrame;
    private sum;
    private peak;
    private heavyFrames;
    private warmCost;
    /** True once every event and frame has been seen. */
    done: boolean;
    /** Set when `done`: no frame is costly enough to share. */
    light: boolean;
    /** Set when `done`: media time of the costliest frame that is a fit source for a warm draw, -1 for none. */
    warmMs: number;
    /** True once an event animates the shape of a font with complex outlines, see `EventCost`. */
    animatesComplex: boolean;
    private readonly complex;
    constructor(renderer: CpuRenderer);
    /** Works for about `sliceMs`. True when the pass is done. */
    step(sliceMs: number, warmCapMs: number): boolean;
    private addEvent;
    private isComplex;
    private growTo;
    private sweepFrame;
}
