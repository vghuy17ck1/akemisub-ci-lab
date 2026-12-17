export interface BlurredMask {
    /** w x h bytes, no row padding. */
    readonly pixels: Uint8Array;
    readonly w: number;
    readonly h: number;
    /** How far the mask grew to the left and the top. */
    readonly growX: number;
    readonly growY: number;
}
export declare class WebGpuBlur {
    private readonly device;
    private readonly pipelines;
    private readonly gaussian;
    private readonly methodX;
    private readonly methodY;
    constructor(device: GPUDevice);
    /**
     * Blurs a mask like `BitmapFilter.synthBlur`: the Gaussian when `r2x` or `r2y` is above 0.001,
     * then `be` passes of the box blur. Reads the result back, which only the gate test needs.
     */
    blur(pixels: Uint8Array, w: number, h: number, stride: number, r2x: number, r2y: number, be: number): Promise<BlurredMask>;
    private static tight;
    private run;
    private static outputSize;
}
