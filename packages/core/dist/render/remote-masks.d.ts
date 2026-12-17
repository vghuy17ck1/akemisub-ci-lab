import { DrawnEvent } from './drawn-event.js';
import { type EventBatch } from './event-batch.js';
export declare class RemoteMask {
    /** The id plans carry, from the counter of this thread's own masks. */
    readonly id: number;
    evicted: boolean;
    lastUse: number;
    older: RemoteMask | null;
    newer: RemoteMask | null;
    private readonly store;
    readonly sender: number;
    readonly senderId: number;
    readonly bytes: Uint8Array;
    constructor(store: RemoteMasks, sender: number, senderId: number, bytes: Uint8Array);
    /** Keeps the mask for another frame. @frameLoop */
    touch(): void;
}
export declare class RemoteMasks {
    frame: number;
    totalBytes: number;
    readonly maxBytes: number;
    private oldest;
    private newest;
    private readonly senders;
    constructor(maxBytes?: number);
    /** The events of a batch. They hold until the next batch of the same sender. @frameLoop */
    receive(index: number, batch: EventBatch): readonly DrawnEvent[];
    /** Call after the frame is built: drops the masks unused longest while over the limit. @frameLoop */
    endFrame(): void;
    /** @internal @frameLoop */
    moveToNewest(mask: RemoteMask): void;
    /** @frameLoop */
    private unlink;
    /** @frameLoop */
    private drop;
    /** The ids of a sender that were dropped, to tell it with its next call. @frameLoop */
    takeDropped(index: number): Int32Array;
    /** @frameLoop */
    private sender;
}
