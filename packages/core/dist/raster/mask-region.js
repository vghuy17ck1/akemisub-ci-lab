// Mask buffers cut from a region of the kernel memory, so a kernel can read and write a mask in
// place. The region is cut into chunks. A chunk belongs to one size class while any of its blocks is
// in use, then goes back to the pool of chunks and any class can take it, so the region does not
// fragment by size. The memory must not grow, because that detaches every view.
import { BufferPool } from './buffer-pool.js';
/** The unit the region hands to a size class. */
export const REGION_CHUNK_BYTES = 1024 * 1024;
/** Buffers larger than this are not cut from the region. */
export const REGION_BLOCK_MAX = 256 * 1024;
const CHUNK_SHIFT = 20;
const GRANULE_SHIFT = 8; // the smallest block is 256 bytes
const NONE = -1;
/** The most renderers that can use one region at the same time. */
export const REGION_MAX_LEASES = 255;
/** The blocks of one renderer. Closing it, or `reset`, gives all of them back. */
export class RegionLease {
    region;
    owner;
    closed = false;
    /** @internal Made by `MaskRegion.lease`. */
    constructor(region, owner) {
        this.region = region;
        this.owner = owner;
    }
    /** @frameLoop */
    take(length) {
        return this.closed ? null : this.region.take(length, this.owner);
    }
    /** @frameLoop */
    owns(buffer) {
        return this.region.owns(buffer);
    }
    /** @frameLoop */
    release(buffer) {
        if (!this.closed)
            this.region.release(buffer, this.owner);
    }
    /** Gives back every block of this lease. For the buffers of a cache that is dropped. */
    reset() {
        if (!this.closed)
            this.region.releaseAll(this.owner);
    }
    /** Gives back every block, and the lease cannot take any more. */
    close() {
        if (this.closed)
            return;
        this.closed = true;
        this.region.closeLease(this.owner);
    }
}
export class MaskRegion {
    /** Takes that got a block. */
    takes = 0;
    /** Takes that got memory that had held a block before. */
    reused = 0;
    /** Takes that found no free block and no free chunk. */
    misses = 0;
    /** Buffers released that were not in use, which is a bug in the caller. */
    badReleases = 0;
    size;
    memory;
    buffer;
    base;
    end;
    chunks;
    // class index by block bytes / 64, which every class size is a multiple of
    classOf = new Int16Array(REGION_BLOCK_MAX / 64 + 1);
    classBytes;
    classBlocks;
    // per chunk: its class (NONE when free), the blocks in use, the blocks cut for the first time and
    // the head of the released blocks
    chunkClass;
    chunkLive;
    chunkCut;
    chunkFree;
    // per chunk: the most bytes of it that were ever in a block, whatever the class
    chunkHigh;
    // per class: the chunks that have a block to give, as a stack
    roomChunks;
    roomCount;
    freeChunks;
    freeChunkCount = 0;
    // per granule: the next released block of the chunk, and whether the block is in use
    nextFree;
    // per granule: the lease that has the block, 0 when it is free
    owners;
    freeOwners = [];
    nextOwner = 1;
    live = 0;
    /** `base` and `size` are in bytes. The size is cut to whole chunks. */
    constructor(memory, base, size) {
        this.memory = memory;
        this.buffer = memory.buffer;
        this.base = base;
        this.chunks = Math.floor(size / REGION_CHUNK_BYTES);
        this.size = this.chunks * REGION_CHUNK_BYTES;
        this.end = base + this.size;
        const sizes = [];
        for (let s = 1 << GRANULE_SHIFT; s <= REGION_BLOCK_MAX; s = BufferPool.classSize(s + 1)) {
            this.classOf[s >> 6] = sizes.length;
            sizes.push(s);
        }
        this.classBytes = Int32Array.from(sizes);
        this.classBlocks = Int32Array.from(sizes, (s) => Math.floor(REGION_CHUNK_BYTES / s));
        this.chunkClass = new Int32Array(this.chunks).fill(NONE);
        this.chunkLive = new Int32Array(this.chunks);
        this.chunkCut = new Int32Array(this.chunks);
        this.chunkFree = new Int32Array(this.chunks).fill(NONE);
        this.chunkHigh = new Int32Array(this.chunks);
        this.roomChunks = new Int32Array(sizes.length * this.chunks);
        this.roomCount = new Int32Array(sizes.length);
        this.freeChunks = new Int32Array(this.chunks);
        this.nextFree = new Int32Array(this.size >> GRANULE_SHIFT);
        this.owners = new Uint8Array(this.size >> GRANULE_SHIFT);
        this.reset();
    }
    /** Bytes of the chunks that are in use. */
    get chunkBytes() {
        return (this.chunks - this.freeChunkCount) * REGION_CHUNK_BYTES;
    }
    /** Bytes of the blocks that are in use. */
    get liveBytes() {
        return this.live;
    }
    /** A lease for one renderer, or null when the region has `REGION_MAX_LEASES` open. */
    lease() {
        let owner = this.freeOwners.pop();
        if (owner === undefined) {
            if (this.nextOwner > REGION_MAX_LEASES)
                return null;
            owner = this.nextOwner++;
        }
        return new RegionLease(this, owner);
    }
    /** Gives back the blocks of a lease. Used by `RegionLease.reset`. */
    releaseAll(owner) {
        if (this.live === 0)
            return;
        const owners = this.owners;
        for (let g = 0; g < owners.length; g++) {
            if (owners[g] === owner)
                this.freeBlock(g);
        }
    }
    /** Used by `RegionLease.close`. */
    closeLease(owner) {
        this.releaseAll(owner);
        this.freeOwners.push(owner);
    }
    /** Makes every block free, for every lease. */
    reset() {
        this.chunkClass.fill(NONE);
        this.chunkLive.fill(0);
        this.chunkCut.fill(0);
        this.chunkFree.fill(NONE);
        this.roomCount.fill(0);
        this.owners.fill(0);
        this.live = 0;
        for (let c = 0; c < this.chunks; c++)
            this.freeChunks[c] = this.chunks - 1 - c;
        this.freeChunkCount = this.chunks;
    }
    /**
     * A buffer of the class size of `length` with unspecified contents. Null when the length is 0, over
     * `REGION_BLOCK_MAX`, or the region has no room.
     * @frameLoop
     */
    take(length, owner) {
        if (length <= 0 || length > REGION_BLOCK_MAX || this.memory.buffer !== this.buffer)
            return null;
        const cls = this.classOf[BufferPool.classSize(length) >> 6];
        const bytes = this.classBytes[cls];
        let chunk = NONE;
        if (this.roomCount[cls] > 0) {
            chunk = this.roomChunks[cls * this.chunks + this.roomCount[cls] - 1];
        }
        else if (this.freeChunkCount > 0) {
            chunk = this.freeChunks[--this.freeChunkCount];
            this.chunkClass[chunk] = cls;
            this.chunkCut[chunk] = 0;
            this.chunkFree[chunk] = NONE;
            this.roomChunks[cls * this.chunks + this.roomCount[cls]] = chunk;
            this.roomCount[cls] = this.roomCount[cls] + 1;
        }
        if (chunk === NONE) {
            this.misses++;
            return null;
        }
        let granule = this.chunkFree[chunk];
        if (granule !== NONE) {
            this.chunkFree[chunk] = this.nextFree[granule];
            this.reused++;
        }
        else {
            const cut = this.chunkCut[chunk];
            const end = (cut + 1) * bytes;
            granule = ((chunk << CHUNK_SHIFT) + cut * bytes) >> GRANULE_SHIFT;
            this.chunkCut[chunk] = cut + 1;
            if (end <= this.chunkHigh[chunk])
                this.reused++;
            else
                this.chunkHigh[chunk] = end;
        }
        this.chunkLive[chunk] = this.chunkLive[chunk] + 1;
        // the chunk is on top of its class stack, and leaves it when nothing is left to give
        if (this.chunkFree[chunk] === NONE && this.chunkCut[chunk] === this.classBlocks[cls]) {
            this.roomCount[cls] = this.roomCount[cls] - 1;
        }
        this.owners[granule] = owner;
        this.live += bytes;
        this.takes++;
        // frame-loop-ignore: a view of the region for each block handed out
        return new Uint8Array(this.buffer, this.base + (granule << GRANULE_SHIFT), bytes);
    }
    /** True for a buffer made by `take`. @frameLoop */
    owns(buffer) {
        // the offset first: reading `buffer` of a view is slow, and most buffers are not in the range
        const offset = buffer.byteOffset;
        return offset >= this.base && offset < this.end && buffer.buffer === this.buffer;
    }
    /** Gives a block of the lease `owner` back. The caller must not use the buffer afterwards. @frameLoop */
    release(buffer, owner) {
        const granule = (buffer.byteOffset - this.base) >> GRANULE_SHIFT;
        if (!this.owns(buffer) || this.owners[granule] !== owner) {
            this.badReleases++;
            return;
        }
        this.freeBlock(granule);
    }
    /** @frameLoop */
    freeBlock(granule) {
        const chunk = granule >> (CHUNK_SHIFT - GRANULE_SHIFT);
        const cls = this.chunkClass[chunk];
        const full = this.chunkFree[chunk] === NONE && this.chunkCut[chunk] === this.classBlocks[cls];
        this.owners[granule] = 0;
        this.nextFree[granule] = this.chunkFree[chunk];
        this.chunkFree[chunk] = granule;
        this.live -= this.classBytes[cls];
        const live = this.chunkLive[chunk] - 1;
        this.chunkLive[chunk] = live;
        if (full) {
            this.roomChunks[cls * this.chunks + this.roomCount[cls]] = chunk;
            this.roomCount[cls] = this.roomCount[cls] + 1;
        }
        if (live === 0)
            this.freeChunk(chunk, cls);
    }
    // An empty chunk leaves its class, and any class can take it. It has room, so it is on the stack.
    /** @frameLoop */
    freeChunk(chunk, cls) {
        const stack = cls * this.chunks;
        const count = this.roomCount[cls];
        for (let i = 0; i < count; i++) {
            if (this.roomChunks[stack + i] !== chunk)
                continue;
            this.roomChunks[stack + i] = this.roomChunks[stack + count - 1];
            this.roomCount[cls] = count - 1;
            break;
        }
        this.chunkClass[chunk] = NONE;
        this.freeChunks[this.freeChunkCount++] = chunk;
    }
}
