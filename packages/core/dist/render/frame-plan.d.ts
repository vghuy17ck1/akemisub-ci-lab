import type { CompositeEntry, CpuMasks } from '../raster/composite-cache.js';
/** Bytes for masks the renderer makes itself (vector clips, backgrounds), reused every frame. */
export declare class MaskPool {
    private chunks;
    private used;
    private cursor;
    private chunk;
    /** Runs handed out since creation. */
    allocations: number;
    /** Returns a run of `size` bytes, zeroed unless `zero` is false. @frameLoop */
    alloc(size: number, zero?: boolean): Uint8Array;
    /** Makes every earlier run available again. @frameLoop */
    reset(): void;
    /** @frameLoop */
    private nextChunk;
}
export declare class FramePlan {
    count: number;
    /** Time of the frame the plan was made for, in ms. */
    timeMs: number;
    /** Size of the frame the plan was made for. */
    frameWidth: number;
    frameHeight: number;
    /** Counts up whenever the images differ from the previous plan. A plan kept for the same static events keeps its version. */
    version: number;
    private capacity;
    /** Backing bytes of each mask. A mask starts at `offset` and has `stride` bytes per row. */
    buffers: Uint8Array[];
    offset: Int32Array;
    stride: Int32Array;
    width: Int32Array;
    height: Int32Array;
    dstX: Int32Array;
    dstY: Int32Array;
    /** 0xRRGGBBAA as libass stores it. AA is transparency: 0 is opaque. */
    color: Uint32Array;
    /** Id of the backing mask for atlas caching. 0 for a mask that lasts one frame. */
    maskId: Int32Array;
    /** Size of the whole backing mask when `maskId` is not 0. It starts at byte 0 of `buffers[i]`. */
    maskW: Int32Array;
    maskH: Int32Array;
    /**
     * The composite whose GPU-filtered mask the image draws, or null. The mask has no pixels in
     * `buffers[i]`: the device asks for them by `maskId` when the atlas does not hold the mask.
     */
    owners: (CompositeEntry | null)[];
    /** Makes the filtered masks of an owner on the CPU, for what the device cannot filter. */
    cpuMasks: ((owner: CompositeEntry) => CpuMasks) | null;
    readonly pool: MaskPool;
    private shownCount;
    private shownWidth;
    private shownHeight;
    private shownBuffers;
    private shownFields;
    constructor(capacity?: number);
    /** Empties the list and frees the pool bytes. @frameLoop */
    clear(): void;
    /** my_draw_bitmap. Returns the image index. @frameLoop */
    add(buffer: Uint8Array, offset: number, stride: number, w: number, h: number, x: number, y: number, color: number, maskId?: number, maskW?: number, maskH?: number, owner?: CompositeEntry | null): number;
    /**
     * Counts the version up unless the images match the last finished list, like
     * ass_detect_change. Masks without an id last one frame, so they count as changed. @frameLoop
     */
    finish(): void;
    private growShown;
    /** @frameLoop */
    private sameImages;
    private grow;
    private static growI32;
}
