import { GpuAtlas, type GpuAtlasOptions } from './gpu-atlas.js';
/** Bytes of a page. A mask never crosses a page. */
export declare const LINEAR_PAGE_BYTES: number;
/** Masks up to this width and height stay in the atlas between frames. */
export declare const LINEAR_KEEP_SIDE = 1024;
/** Options for an atlas of at most `maxBytes`, the most the device binds. `pageSize` in bytes. */
export declare function linearAtlasOptions(maxBytes: number, override?: Partial<GpuAtlasOptions>): GpuAtlasOptions;
/** The bytes from row to row a mask of width `w` and source row `stride` has in the atlas. */
export declare function uploadPitch(stride: number, w: number): number;
/** The bytes a mask of `h` rows takes in the atlas, rounded to 4 for the next one. */
export declare function bytesFor(pitch: number, w: number, h: number): number;
export declare class LinearAtlas extends GpuAtlas {
    private readonly top;
    constructor(options: GpuAtlasOptions);
    protected tryShelf(page: number, w: number, h: number): boolean;
    protected clearShelves(page: number): void;
}
