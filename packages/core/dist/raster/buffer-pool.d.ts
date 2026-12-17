import type { RegionLease } from './mask-region.js';
/** Buffers up to this size are cut from a slab, larger ones are arrays of their own. */
export declare const SLAB_MAX_BUFFER: number;
export declare const SLAB_BYTES: number;
export declare const BUFFER_POOL_BYTES: number;
export declare class BufferPool {
    /** The most bytes kept, free and held together. */
    maxBytes: number;
    /** Without slabs every buffer is its own array, so a kept one holds no other memory. */
    slabs: boolean;
    /** Test hook: a taken buffer is filled with this byte first, to show code that reads stale bytes. */
    poison: number;
    takes: number;
    reused: number;
    slabsMade: number;
    private slab;
    private slabUsed;
    private readonly free;
    private readonly region;
    private held;
    private heldCount;
    private bytes;
    /** With a region, buffers are cut from it when they fit, and go back to it. Else heap arrays. */
    constructor(maxBytes?: number, region?: RegionLease | null);
    /** The length of the buffer `take` gives for `size`: sizes share a class to make reuse likely. @frameLoop */
    static classSize(size: number): number;
    /** A buffer of at least `size` bytes with unspecified contents. @frameLoop */
    take(size: number): Uint8Array<ArrayBuffer>;
    /** @frameLoop */
    private cut;
    /** Gives a buffer back. It is reused only after `releaseHeld`. Other lengths are dropped. @frameLoop */
    retire(buffer: Uint8Array<ArrayBuffer>): void;
    /** The plan that could read the held buffers is gone, so they can be taken now. @frameLoop */
    releaseHeld(): void;
    /** Retires a buffer that was cut from the region, and ignores any other. @frameLoop */
    retireRegion(buffer: Uint8Array<ArrayBuffer>): void;
    /** Test hook: true when the pool holds this very array, free or held. */
    has(buffer: Uint8Array<ArrayBuffer>): boolean;
    get heldBuffers(): number;
}
