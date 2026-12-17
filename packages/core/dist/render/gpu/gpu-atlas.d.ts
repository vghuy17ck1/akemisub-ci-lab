export interface GpuAtlasOptions {
    /** Width and height of a layer. */
    readonly pageSize: number;
    /** Layers that start empty for every batch. */
    readonly scratchPages: number;
    /** Most persistent layers. 0 keeps no mask between frames. */
    readonly maxPages: number;
}
/** A mask drawn within this many frames is live when layers are checked for reuse. */
export declare const LIVE_MASK_FRAMES = 4;
/** A layer whose live masks are under this share of its mask bytes is cleared before the texture grows. */
export declare const SPARSE_LAYER_SHARE = 0.25;
/** Options for a device with an array texture. Hardware limits can lower the sizes. */
export declare function arrayAtlasOptions(maxTextureSize: number, maxLayers: number, override?: Partial<GpuAtlasOptions>): GpuAtlasOptions;
export declare class GpuAtlas {
    readonly pageSize: number;
    readonly scratchPages: number;
    readonly maxPages: number;
    /** Position of the last placement: layer, x and y. */
    page: number;
    x: number;
    y: number;
    /** Persistent layers in use. They are allocated in powers of two, so the texture grows rarely. */
    allocated: number;
    /** Masks found, masks placed, layers cleared to make room. */
    hits: number;
    placed: number;
    evictions: number;
    private readonly shelfX;
    private readonly shelfY;
    private readonly shelfH;
    private readonly usedFrame;
    private readonly usedBatch;
    private readonly layerBytes;
    private readonly layerLive;
    private frame;
    private batch;
    private cursor;
    private readonly slots;
    private slotId;
    private slotPage;
    private slotX;
    private slotY;
    private slotTop;
    private slotUsed;
    private slotBytes;
    private free;
    constructor(options: GpuAtlasOptions);
    /** Layers the texture needs. */
    get depth(): number;
    beginFrame(): void;
    /** Empties the scratch layers. Layers used by the earlier batch can be cleared from now on. */
    beginBatch(): void;
    /** Looks for a resident mask. Sets `page`, `x`, `y` and returns true when it is there. */
    find(id: number): boolean;
    /**
     * Finds room for a mask of `w` x `h` that stays, and remembers it under `id`. Sets `page`, `x`
     * and `y`. False when every persistent layer is in use by the batch being built.
     */
    keep(id: number, w: number, h: number): boolean;
    /** Finds room for pixels that last this batch. False when the scratch layers are full. */
    scratch(w: number, h: number): boolean;
    private placePersistent;
    private evictSparse;
    private evictAndPlace;
    private clearAndPlace;
    private touch;
    protected clearShelves(page: number): void;
    protected tryShelf(page: number, w: number, h: number): boolean;
    private takeSlot;
    private growSlots;
    private static grown;
}
