import type { Buffer, Direction } from '../buffer.js';
import type { ShapeFont } from '../font.js';
import type { OtMapBuilder } from '../map.js';
import type { ShapePlan } from '../plan.js';
export declare const NORMALIZATION_NONE = 0;
export declare const NORMALIZATION_DECOMPOSED = 1;
/** Composes marks onto bases, never base to base. */
export declare const NORMALIZATION_COMPOSED_DIACRITICS = 2;
/** Decomposes fully and recomposes. */
export declare const NORMALIZATION_COMPOSED_DIACRITICS_NO_SHORT_CIRCUIT = 3;
export declare const NORMALIZATION_AUTO = 4;
export type NormalizationMode = 0 | 1 | 2 | 3 | 4;
export declare const ZERO_WIDTH_MARKS_NONE = 0;
export declare const ZERO_WIDTH_MARKS_BY_GDEF_EARLY = 1;
export declare const ZERO_WIDTH_MARKS_BY_GDEF_LATE = 2;
export type ZeroWidthMarks = 0 | 1 | 2;
/** What a shaper sees while the plan's features are collected. */
export interface ShapePlanner {
    readonly map: OtMapBuilder;
    readonly direction: Direction;
    readonly script: number;
}
export interface ComplexShaper {
    /** Adds the shaper's features and pauses, before the common features. */
    readonly collectFeatures?: (planner: ShapePlanner) => void;
    /** Runs after the common and user features are added. */
    readonly overrideFeatures?: (planner: ShapePlanner) => void;
    /** The result is kept as `plan.data`. */
    readonly createData?: (plan: ShapePlan, font: ShapeFont) => unknown;
    readonly preprocessText?: (plan: ShapePlan, font: ShapeFont, buffer: Buffer) => void;
    readonly postprocessGlyphs?: (plan: ShapePlan, font: ShapeFont, buffer: Buffer) => void;
    readonly normalizationPreference: NormalizationMode;
    /** Writes the two halves of `ab` to `out`; the second is 0 for a singleton. */
    readonly decompose?: (plan: ShapePlan, font: ShapeFont, ab: number, out: Uint32Array) => boolean;
    /** The composition of `a` and `b`, 0 for none. */
    readonly compose?: (plan: ShapePlan, font: ShapeFont, a: number, b: number) => number;
    /** Sets feature masks; does not change characters. */
    readonly setupMasks?: (plan: ShapePlan, font: ShapeFont, buffer: Buffer) => void;
    /** GPOS applies only when its chosen script is this tag; 0 for any. */
    readonly gposTag: number;
    readonly reorderMarks?: (plan: ShapePlan, buffer: Buffer, start: number, end: number) => void;
    readonly zeroWidthMarks: ZeroWidthMarks;
    readonly fallbackPosition: boolean;
}
export declare const DEFAULT_SHAPER: ComplexShaper;
export declare const DUMBER_SHAPER: ComplexShaper;
