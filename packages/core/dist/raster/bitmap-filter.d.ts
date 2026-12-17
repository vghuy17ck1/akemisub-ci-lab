import type { BlurKernel, MaskKernel } from '../kernels/kernel-types.js';
import type { Bitmap } from './bitmap.js';
export declare class BitmapFilter {
    private static carry;
    private readonly gaussian;
    private mask;
    setBlurKernel(kernel: BlurKernel | null): void;
    setMaskKernel(kernel: MaskKernel | null): void;
    /** `shiftBitmap`, in WebAssembly when there is a kernel that holds the mask. @frameLoop */
    shift(bm: Bitmap, shiftX: number, shiftY: number): void;
    /** `dst.copyFrom(src)` and then `shift(dst)`, in one pass when both masks are kernel blocks. @frameLoop */
    copyShift(dst: Bitmap, src: Bitmap, shiftX: number, shiftY: number): void;
    private readonly box;
    /** @frameLoop */
    synthBlur(bm: Bitmap, be: number, r2x: number, r2y: number): void;
    /** The blur of `input` into `bm`, see `GaussianBlur.blurFrom`. @frameLoop */
    blurFrom(bm: Bitmap, input: Bitmap, r2x: number, r2y: number): boolean;
    /** `fixOutline`, in WebAssembly when both masks are kernel blocks. @frameLoop */
    fix(bmG: Bitmap, bmO: Bitmap): void;
    /**
     * ass_fix_outline: subtracts half of the fill from the border where they overlap.
     * @frameLoop
     */
    static fixOutline(bmG: Bitmap, bmO: Bitmap): void;
    /**
     * ass_shift_bitmap: moves a bitmap by a fraction of a pixel, in 26.6 units.
     * @frameLoop
     */
    static shiftBitmap(bm: Bitmap, shiftX: number, shiftY: number): void;
}
