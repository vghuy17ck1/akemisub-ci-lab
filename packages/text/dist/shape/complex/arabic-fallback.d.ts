import type { Buffer } from '../buffer.js';
import type { ShapeFont } from '../font.js';
import type { ShapePlan } from '../plan.js';
export declare class ArabicFallbackPlan {
    private readonly applier;
    private readonly masks;
    private constructor();
    /** The plan for a font, or null when it has none of the forms. */
    static create(plan: ShapePlan, font: ShapeFont, buffer: Buffer): ArabicFallbackPlan | null;
    private static unicode;
    private static win1256;
    apply(buffer: Buffer): void;
}
