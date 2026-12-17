import type { DrawnEvent } from './drawn-event.js';
/** Ints per event: the box fields of `EventPlacement`, flags, the image count and microseconds. */
export declare const EVENT_INTS = 12;
/** Ints per image: offset, stride, width, height, x, y, color, mask id and size. */
export declare const IMAGE_INTS = 10;
export declare const EVENT_DRAWN = 1;
export declare const EVENT_NEEDS_MAIN = 2;
/** The events of one call, in its order. Every array in it can be transferred. */
export interface EventBatch {
    readonly events: Int32Array;
    readonly images: Int32Array;
    /** The ids of the masks sent for the first time. */
    readonly ids: Int32Array;
    /** Their bytes, each in a buffer the receiver keeps. */
    readonly masks: readonly Uint8Array[];
    /** The masks that last one frame. */
    readonly bytes: Uint8Array;
}
/** The drawing renderer's side: knows which masks the other side holds. */
export declare class EventSender {
    private readonly held;
    private readonly copies;
    /** The other side dropped these masks. */
    forget(ids: ArrayLike<number>): void;
    pack(drawn: readonly DrawnEvent[], count: number): EventBatch;
    private static length;
}
