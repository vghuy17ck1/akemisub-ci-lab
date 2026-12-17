import type { EventPlacement } from './placement.js';
/** Last placement of each event, libass ASS_RenderPriv. */
export declare class CollisionState {
    private top;
    private left;
    private width;
    private height;
    private renderId;
    private usedX0;
    private usedY0;
    private usedX1;
    private usedY1;
    private used;
    /** Bump to forget all placements, as libass does when the frame size or fonts change. */
    currentRenderId: number;
    constructor(eventCount: number);
    /**
     * Moves the events of one frame apart. `events[0..count)` are in libass order: by Layer, then
     * ReadOrder.
     *
     * @frameLoop
     */
    fixFrame(events: readonly EventPlacement[], count: number): void;
    /** @frameLoop */
    private fixLayer;
    /** @frameLoop */
    private fitRect;
    /** @frameLoop */
    private misses;
    /** @frameLoop */
    private overlaps;
    /** @frameLoop */
    private add;
    /** @frameLoop */
    private sortUsed;
    /** @frameLoop */
    private touch;
    /** @frameLoop */
    private forget;
    /** @frameLoop */
    private shift;
    private grow;
}
