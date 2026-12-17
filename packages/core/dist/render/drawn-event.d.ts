import { EventPlacement } from '../layout/placement.js';
import type { FramePlan } from './frame-plan.js';
import type { RemoteMask } from './remote-masks.js';
/** An event's box before collisions and its images, `images[start, end)`. */
export declare class DrawnEvent extends EventPlacement {
    start: number;
    end: number;
    /** False when the event has nothing to draw. */
    drawn: boolean;
    /** True when the drawing renderer lacked a font: the frame's renderer draws the event. */
    needsMain: boolean;
    /** Milliseconds the drawing renderer spent on it. */
    cost: number;
    readonly images: FramePlan;
    /** The kept masks of the images, for an event received from another renderer. */
    readonly masks: RemoteMask[];
    constructor(images: FramePlan);
    /** Appends the images to a frame's list and gives `slot` the box. @frameLoop */
    copyTo(out: FramePlan, slot: EventPlacement): void;
}
/** Where a frame gets events that other renderers drew. */
export interface EventSource {
    /** True for an event another renderer draws for this frame. @frameLoop */
    claims(ev: number): boolean;
    /** The drawn event, or null when the frame's renderer has to draw it after all. @frameLoop */
    take(ev: number): DrawnEvent | null;
    /** The time the frame's renderer spent on an event it drew in `renderShared`. @frameLoop */
    spent?(ev: number, ms: number): void;
    /**
     * For frames whose events are shared by claims: starts the frame's own claims again from the
     * first, as a retry of the frame does. @frameLoop
     */
    begin?(): void;
    /** True for an event that is in a unit that some party claims, the renderer included. @frameLoop */
    inUnit?(ev: number): boolean;
    /**
     * The events of the next unit the renderer claims, written to `out`. Their number, or -1 when
     * no unit is left for it. @frameLoop
     */
    nextOwn?(out: Int32Array): number;
}
