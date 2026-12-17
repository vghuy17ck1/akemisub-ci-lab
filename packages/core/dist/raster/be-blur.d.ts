import type { Bitmap } from './bitmap.js';
export declare class BoxBlur {
    private colPix;
    private colSum;
    /**
     * The be part of ass_synth_blur: be passes of the [1 2 1] box kernel.
     * @frameLoop
     */
    blur(bm: Bitmap, be: number): void;
    /** @frameLoop */
    private static pre;
    /** @frameLoop */
    private static post;
    /** @frameLoop */
    private kernel;
}
