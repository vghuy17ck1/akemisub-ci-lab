import { type Buffer } from '../buffer.js';
import type { ShapeFont } from '../font.js';
import type { ShapePlan } from '../plan.js';
import { ArabicFallbackPlan } from './arabic-fallback.js';
import { type ComplexShaper } from './shaper.js';
export declare class ArabicPlan {
    /** Mask per action; NONE and the stretching values get 0. */
    readonly masks: Uint32Array<ArrayBuffer>;
    readonly doFallback: boolean;
    readonly hasStch: boolean;
    private fallback;
    constructor(plan: ShapePlan);
    /** The fallback lookups, built the first time a run needs them; null when the font has none. */
    fallbackPlan(plan: ShapePlan, font: ShapeFont, b: Buffer): ArabicFallbackPlan | null;
}
/** Joining actions to feature masks; the Universal Shaping Engine shares it. */
export declare function setupArabicMasks(data: ArabicPlan, script: number, b: Buffer): void;
export declare const ARABIC_SHAPER: ComplexShaper;
