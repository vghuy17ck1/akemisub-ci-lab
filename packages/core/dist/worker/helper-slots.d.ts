import { type SlotEvents } from '../ass/slot-track.js';
import type { CpuRenderer } from '../render/cpu-renderer.js';
export interface SlotRequest {
    readonly slots: Int32Array;
    readonly languages: Uint8Array;
    readonly added: SlotEvents;
    readonly reset: boolean;
}
export declare class HelperSlots {
    private static readonly MAX_CHARS;
    readonly capacity: number;
    private readonly slotOf;
    private chars;
    constructor(capacity: number);
    /** What a helper needs to draw `events[0, count)`. `count` is at most `capacity`. */
    take(renderer: CpuRenderer, events: Int32Array, count: number): SlotRequest;
}
