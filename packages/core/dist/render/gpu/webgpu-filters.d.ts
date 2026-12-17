/** A mask with its place in the frame and no row padding. */
export interface PlacedMask {
    readonly pixels: Uint8Array;
    readonly w: number;
    readonly h: number;
    readonly left: number;
    readonly top: number;
}
export declare class WebGpuFilters {
    private readonly device;
    private readonly layout;
    private readonly fixOutlinePipeline;
    private readonly shiftHorzPipeline;
    private readonly shiftVertPipeline;
    constructor(device: GPUDevice);
    /** ass_fix_outline on the border mask `o`, given the fill mask `g`. Returns the new border. */
    fixOutline(g: PlacedMask, o: PlacedMask): Promise<Uint8Array>;
    /** ass_shift_bitmap: moves a mask by a fraction of a pixel, in 26.6 units (0 to 63 each). */
    shift(m: PlacedMask, shiftX: number, shiftY: number): Promise<Uint8Array>;
    private run;
}
