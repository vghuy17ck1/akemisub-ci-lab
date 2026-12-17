import { FontManager } from '../fonts/index.js';
import { type CpuRendererOptions } from '../render/cpu-renderer.js';
export type WarmUpOptions = Pick<CpuRendererOptions, 'tileOrder' | 'cacheLimits' | 'fillKernel' | 'blurKernel' | 'maskKernel'>;
export declare class WarmUp {
    /** Frames drawn so far. */
    frames: number;
    /** Whether the sample has text events, which need a font. */
    readonly withText: boolean;
    private readonly renderer;
    private constructor();
    /** `source` lends a loaded face, so text events can be drawn. Without one, only drawings are. */
    static create(source: FontManager, options: WarmUpOptions): Promise<WarmUp>;
    get done(): boolean;
    /** Draws frames for about SLICE_MS, at least one. */
    slice(): Promise<void>;
    dispose(): void;
}
