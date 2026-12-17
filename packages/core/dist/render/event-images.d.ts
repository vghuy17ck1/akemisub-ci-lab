import type { MaskKernel } from '../kernels/kernel-types.js';
import type { EventLayoutArena } from '../layout/arena.js';
import type { EventPlacement } from '../layout/placement.js';
import type { FrameScaleState } from '../layout/scale.js';
import type { CombinedRuns, GlyphRasterContext } from '../raster/combine.js';
import type { FramePlan } from './frame-plan.js';
/** What the image builder reads of an event's layout, kept after the arena moves on to the next event. */
export declare class EventImageInput {
    endBorderStyle: number;
    clipMode: number;
    clipX0: number;
    clipY0: number;
    clipX1: number;
    clipY1: number;
    clipDrawingTextId: number;
    clipDrawingScale: number;
    clipDrawingMode: number;
    endShadowX: number;
    endShadowY: number;
    endC3: number;
    fade: number;
    screenScaleX: number;
    screenScaleY: number;
    borderScaleX: number;
    borderScaleY: number;
    /** @frameLoop */
    capture(a: EventLayoutArena, s: FrameScaleState): void;
}
export declare class EventImageBuilder {
    /** The kernel that multiplies masks by a vector clip, or null for TypeScript. */
    maskKernel: MaskKernel | null;
    private readonly params;
    private readonly clipMatrix;
    private clipX0;
    private clipY0;
    private clipX1;
    private clipY1;
    private inverse;
    private frameW;
    private frameH;
    private owner;
    private zx;
    private zy;
    private sx;
    private sy;
    /**
     * Appends the images of one event to `out`, in libass order: the BorderStyle 4 box, shadows,
     * borders, then fills.
     *
     * @frameLoop
     */
    addEvent(out: FramePlan, runs: CombinedRuns, ev: EventImageInput, s: FrameScaleState, raster: GlyphRasterContext, getString: (id: number) => string, box: EventPlacement): void;
    /** @frameLoop */
    private begin;
    /** @frameLoop */
    private renderGlyph;
    /** @frameLoop */
    private renderGlyphInverse;
    /** @frameLoop */
    private blendVectorClip;
    /** @frameLoop */
    private addBackground;
    /** @frameLoop */
    private static lround;
    /** @frameLoop */
    private static clamp;
}
