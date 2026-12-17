export declare const FILTER_BORDER_STYLE_3 = 1;
export declare const FILTER_NONZERO_BORDER = 2;
export declare const FILTER_NONZERO_SHADOW = 4;
export declare const FILTER_FILL_IN_SHADOW = 8;
export declare const FILTER_FILL_IN_BORDER = 16;
/** Not a libass flag: the composite keeps its masks unfiltered and the GPU filters them. */
export declare const FILTER_GPU = 32;
export declare const BLUR_PRECISION: number;
/** quantize_blur's second result, read right after the call. */
export declare class QuantizedBlur {
    value: number;
    shadowMask: number;
}
/** @frameLoop */
export declare function quantizeBlur(radius: number, out: QuantizedBlur): void;
