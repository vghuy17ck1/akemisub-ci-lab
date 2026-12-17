import { type AssTagProgram } from '../ass/tags/tokenizer.js';
import type { EventPlacement } from '../layout/placement.js';
import type { CombinedRuns } from '../raster/combine.js';
import { type CompositeCache } from '../raster/composite-cache.js';
import type { FramePlan } from './frame-plan.js';
import type { RemoteMask } from './remote-masks.js';
export declare class EventReuse {
    private readonly program;
    private readonly still;
    private readonly from;
    private readonly until;
    private readonly renderedAt;
    private readonly drawnIn;
    private readonly records;
    private readonly kept;
    private readonly free;
    private readonly ownMasks;
    private frame;
    constructor(program: AssTagProgram);
    /** True when the event looks the same from `stillFrom` until `stillUntil`, around `timeMs`. @frameLoop */
    isStill(ev: number, timeMs: number): boolean;
    /** @frameLoop */
    stillFrom(ev: number): number;
    /** @frameLoop */
    stillUntil(ev: number): number;
    /** Forgets every kept event, for a change of frame size, fonts or caches. */
    clear(): void;
    /** Lets go of the records that hold evicted masks, and of those off the screen above a limit. @frameLoop */
    endFrame(): void;
    /** True when `ev` has kept images for this time that `replay` can draw. @frameLoop */
    canReplay(ev: number, timeMs: number): boolean;
    /** Appends the kept images of `ev` to `out` and fills `slot`. False when there are none. @frameLoop */
    replay(ev: number, out: FramePlan, slot: EventPlacement, composites: CompositeCache): boolean;
    /**
     * Keeps the images `out[start, end)` just built for `ev`. The masks the event made itself (vector
     * clips, backgrounds) last one frame in the pool, so copies of them are kept, each with an id of
     * its own for the atlas. An event whose copies do not fit the byte budget is not kept.
     *
     * @frameLoop
     */
    store(ev: number, timeMs: number, out: FramePlan, start: number, end: number, slot: EventPlacement, runs: CombinedRuns | null, ownMasks: boolean, remote?: readonly RemoteMask[] | null): void;
    /** @frameLoop */
    private keepOwnMasks;
    /** @frameLoop */
    private static isOwnMask;
    /** @frameLoop */
    private static maskBytes;
    /** @frameLoop */
    private scan;
    /** @frameLoop */
    private changing;
}
