import type { BlurKernel } from '../kernels/kernel-types.js';
import type { Bitmap } from './bitmap.js';
/** restore_blur in ass_render.c: the squared sigma of a quantized blur. @frameLoop */
export declare function restoreBlur(qblur: number): number;
/** Pass count and tap weights of one axis, as find_best_method chooses them. */
export declare class BlurMethod {
    level: number;
    radius: number;
    readonly coeff: Int16Array<ArrayBuffer>;
}
/** The size and origin shift that blurring a mask causes. */
export declare class BlurGrowth {
    w: number;
    h: number;
    /** How far the mask grows to the left and to the top. */
    dx: number;
    dy: number;
}
export declare class GaussianBlur {
    /** WebAssembly passes, which `blur` tries before the TypeScript ones. */
    wasm: BlurKernel | null;
    private readonly planes;
    private readonly methodX;
    private readonly methodY;
    private readonly mu;
    /** Calls of find_best_method that were found in the memo, and those that were computed. */
    memoHits: number;
    memoMisses: number;
    private readonly memoKey;
    private readonly keyBits;
    private readonly keyWords;
    private readonly memoLevel;
    private readonly memoRadius;
    private readonly memoCoeff;
    private readonly kernel;
    private readonly matFreq;
    private readonly vecFreq;
    private readonly vec;
    private readonly mat;
    /**
     * ass_gaussian_blur: blurs bm in place, growing it on every side.
     * @returns false when the blurred bitmap does not fit, leaving bm unchanged
     * @frameLoop
     */
    blur(bm: Bitmap, r2x: number, r2y: number): boolean;
    /**
     * The blur of `input` into `bm`, which takes the size of the result. `bm.left` and `bm.top`
     * must be the origin of `input` and move by the growth. `input` is not changed.
     * @returns false when the blurred bitmap does not fit, leaving `bm` as it was
     * @frameLoop
     */
    blurFrom(bm: Bitmap, input: Bitmap, r2x: number, r2y: number): boolean;
    /**
     * The size and origin ass_gaussian_blur gives a mask of w x h without blurring it, or false when
     * the result does not fit, which leaves the mask as it is.
     * @frameLoop
     */
    growth(w: number, h: number, r2x: number, r2y: number, out: BlurGrowth): boolean;
    /** Chooses the method for one axis. The GPU blur runs the same passes from it. @frameLoop */
    method(out: BlurMethod, r2: number): void;
    /** @frameLoop */
    private copyMethod;
    /** @frameLoop */
    private findBestMethod;
    /** @frameLoop */
    private chooseMethod;
    /** @frameLoop */
    private calcCoeff;
    /** @frameLoop */
    private static calcGauss;
    /** @frameLoop */
    private static coeffFilter;
    /** @frameLoop */
    private static calcMatrix;
    /** @frameLoop */
    private unpack;
    /** @frameLoop */
    private static pack;
    /** @frameLoop */
    private static shrink;
    /** @frameLoop */
    private shrinkHorz;
    /** @frameLoop */
    private shrinkVert;
    /** @frameLoop */
    private expandHorz;
    /** @frameLoop */
    private expandVert;
    /** @frameLoop */
    private blurHorz;
    /** @frameLoop */
    private blurVert;
    /** Number of taps up to the last nonzero coefficient. @frameLoop */
    private static usedTaps;
}
