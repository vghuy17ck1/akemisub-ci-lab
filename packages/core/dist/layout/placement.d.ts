import type { EventLayoutArena } from './arena.js';
import type { FrameScaleState } from './scale.js';
/** The box an event covers on screen, libass EventImages, moved by collision handling. */
export declare class EventPlacement {
    eventIndex: number;
    layer: number;
    readOrder: number;
    top: number;
    left: number;
    width: number;
    height: number;
    detectCollisions: number;
    shiftDirection: number;
    /** Vertical shift fix_collisions applied, in pixels. */
    shift: number;
}
/**
 * Device position of the text origin and the event clip, in screen pixels.
 *
 * @frameLoop
 */
export declare function placeEvent(a: EventLayoutArena, s: FrameScaleState): void;
/** @frameLoop */
export declare function rotationShifts(a: EventLayoutArena, s: FrameScaleState): void;
/** @frameLoop */
export declare function screenPositions(a: EventLayoutArena, s: FrameScaleState): void;
/**
 * The EventImages box, before collisions.
 *
 * @frameLoop
 */
export declare function eventBox(a: EventLayoutArena, s: FrameScaleState, out: EventPlacement): void;
