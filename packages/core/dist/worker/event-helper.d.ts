import type { KernelHandle } from '../kernels/kernel-types.js';
import type { HelperReply, HelperRequest } from './event-protocol.js';
export declare class EventHelper {
    private readonly kernels;
    private readonly shapers;
    private renderer;
    private fonts;
    private sender;
    private reader;
    private generation;
    private claimer;
    private claimBlock;
    private unitSlots;
    private unitLanguages;
    private positions;
    constructor(kernels: () => KernelHandle | null);
    /** The reply and what it can transfer. Call for one message at a time. */
    handle(message: HelperRequest): Promise<[HelperReply, ArrayBuffer[]]>;
    /** False when the warm-up fonts did not apply. */
    private load;
    private drawSample;
    private draw;
    private drawClaimed;
}
