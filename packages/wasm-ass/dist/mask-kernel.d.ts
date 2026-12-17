export declare class WasmAssMaskKernel {
    private readonly memory;
    private bytes;
    private readonly beginCall;
    private readonly addCall;
    private readonly reserveCall;
    private readonly shiftCall;
    private readonly clipCall;
    private readonly shiftAtCall;
    private readonly shiftToCall;
    private readonly fixCall;
    private readonly addAtCall;
    /** Adds done on blocks of the module memory, with no copy. */
    addsInPlace: number;
    /** Shifts done on blocks of the module memory, with no copy. */
    shiftsInPlace: number;
    /** Sources and clips of a vector clip that were read where they are, with no copy. */
    clipsInPlace: number;
    private base;
    private dstSize;
    private dstStride;
    private stage;
    constructor(memory: WebAssembly.Memory, exports: WebAssembly.Exports);
    private live;
    /** Starts an empty destination of dstStride x dstH, for sources up to srcMax bytes. */
    begin(dstStride: number, dstH: number, srcMax: number): boolean;
    /** Adds a w x h source with saturation into the destination at (x, y). */
    add(src: Uint8Array, srcStride: number, w: number, h: number, x: number, y: number): void;
    /** Copies the destination out. */
    finish(dst: Uint8Array): void;
    /** Shifts a mask in place by fractions of a pixel in 1/64. False when it does not fit. */
    shift(buf: Uint8Array, w: number, h: number, stride: number, shiftX: number, shiftY: number): boolean;
    holds(buf: Uint8Array): boolean;
    /**
     * A copy of src (stride x h bytes) shifted into dst, when both are blocks of the module memory.
     * False otherwise, with dst untouched.
     */
    shiftTo(dst: Uint8Array, src: Uint8Array, w: number, h: number, stride: number, shiftX: number, shiftY: number): boolean;
    /**
     * Adds a w x h source into dst at (x, y) with saturation, when both are blocks of the module
     * memory. False otherwise, with dst untouched.
     */
    addTo(dst: Uint8Array, dstStride: number, x: number, y: number, src: Uint8Array, srcStride: number, w: number, h: number): boolean;
    /**
     * `fix_outline` in place over a w x h window of g and o, when both are blocks of the module
     * memory and hold the window. False otherwise, with o untouched.
     */
    fixOutlineTo(g: Uint8Array, gOffset: number, gStride: number, o: Uint8Array, oOffset: number, oStride: number, w: number, h: number): boolean;
    /**
     * dst = (src * clip + 255) >> 8 over a w x h window. The windows start at srcOffset and
     * clipOffset and have their own strides. False when it does not fit.
     */
    mulClip(dst: Uint8Array, dstStride: number, src: Uint8Array, srcOffset: number, srcStride: number, clip: Uint8Array, clipOffset: number, clipStride: number, w: number, h: number): boolean;
    /**
     * buf = (buf * (255 - clip) + 255) >> 8 in place over a w x h window that starts at bufOffset.
     * False when it does not fit, and buf is untouched.
     */
    imulClip(buf: Uint8Array, bufOffset: number, bufStride: number, clip: Uint8Array, clipOffset: number, clipStride: number, w: number, h: number): boolean;
    private place;
}
