/** The unit the region hands to a size class. */
export declare const REGION_CHUNK_BYTES: number;
/** Buffers larger than this are not cut from the region. */
export declare const REGION_BLOCK_MAX: number;
/** The memory a region is cut from. Its `buffer` must not change while the region is in use. */
export interface RegionMemory {
    readonly buffer: ArrayBuffer;
}
/** The most renderers that can use one region at the same time. */
export declare const REGION_MAX_LEASES = 255;
/** The blocks of one renderer. Closing it, or `reset`, gives all of them back. */
export declare class RegionLease {
    private readonly region;
    private readonly owner;
    private closed;
    /** @internal Made by `MaskRegion.lease`. */
    constructor(region: MaskRegion, owner: number);
    /** @frameLoop */
    take(length: number): Uint8Array<ArrayBuffer> | null;
    /** @frameLoop */
    owns(buffer: Uint8Array): boolean;
    /** @frameLoop */
    release(buffer: Uint8Array): void;
    /** Gives back every block of this lease. For the buffers of a cache that is dropped. */
    reset(): void;
    /** Gives back every block, and the lease cannot take any more. */
    close(): void;
}
export declare class MaskRegion {
    /** Takes that got a block. */
    takes: number;
    /** Takes that got memory that had held a block before. */
    reused: number;
    /** Takes that found no free block and no free chunk. */
    misses: number;
    /** Buffers released that were not in use, which is a bug in the caller. */
    badReleases: number;
    readonly size: number;
    private readonly memory;
    private readonly buffer;
    private readonly base;
    private readonly end;
    private readonly chunks;
    private readonly classOf;
    private readonly classBytes;
    private readonly classBlocks;
    private readonly chunkClass;
    private readonly chunkLive;
    private readonly chunkCut;
    private readonly chunkFree;
    private readonly chunkHigh;
    private readonly roomChunks;
    private readonly roomCount;
    private readonly freeChunks;
    private freeChunkCount;
    private readonly nextFree;
    private readonly owners;
    private readonly freeOwners;
    private nextOwner;
    private live;
    /** `base` and `size` are in bytes. The size is cut to whole chunks. */
    constructor(memory: RegionMemory, base: number, size: number);
    /** Bytes of the chunks that are in use. */
    get chunkBytes(): number;
    /** Bytes of the blocks that are in use. */
    get liveBytes(): number;
    /** A lease for one renderer, or null when the region has `REGION_MAX_LEASES` open. */
    lease(): RegionLease | null;
    /** Gives back the blocks of a lease. Used by `RegionLease.reset`. */
    releaseAll(owner: number): void;
    /** Used by `RegionLease.close`. */
    closeLease(owner: number): void;
    /** Makes every block free, for every lease. */
    reset(): void;
    /**
     * A buffer of the class size of `length` with unspecified contents. Null when the length is 0, over
     * `REGION_BLOCK_MAX`, or the region has no room.
     * @frameLoop
     */
    take(length: number, owner: number): Uint8Array<ArrayBuffer> | null;
    /** True for a buffer made by `take`. @frameLoop */
    owns(buffer: Uint8Array): boolean;
    /** Gives a block of the lease `owner` back. The caller must not use the buffer afterwards. @frameLoop */
    release(buffer: Uint8Array, owner: number): void;
    /** @frameLoop */
    private freeBlock;
    /** @frameLoop */
    private freeChunk;
}
