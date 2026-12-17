import type { AatMap } from './aat/map.js';
import { type Direction } from './buffer.js';
import { type ComplexShaper } from './complex/shaper.js';
import type { ShapeFont } from './font.js';
import { type OtMap } from './map.js';
import { type ShaperKind } from './script.js';
/** A feature setting over a cluster range. */
export interface Feature {
    readonly tag: number;
    readonly value: number;
    /** First cluster the setting applies to. */
    readonly start: number;
    /** One past the last cluster; `FEATURE_GLOBAL_END` for the whole buffer. */
    readonly end: number;
}
export declare const FEATURE_GLOBAL_END = 4294967295;
export declare function isGlobalFeature(f: Feature): boolean;
/** The shaper kind a plan for this request uses. */
export declare function planShaperKind(font: ShapeFont, direction: Direction, script: number, language: string): ShaperKind;
export declare class ShapePlan {
    readonly direction: Direction;
    readonly script: number;
    readonly language: string;
    readonly features: readonly Feature[];
    readonly map: OtMap;
    /** The shaper HarfBuzz would use. Kinds without a port shape with the default shaper. */
    readonly shaper: ShaperKind;
    readonly complex: ComplexShaper;
    /** What `complex.createData` returned. */
    readonly data: unknown;
    readonly fracMask: number;
    readonly numrMask: number;
    readonly dnomMask: number;
    readonly rtlmMask: number;
    readonly kernMask: number;
    readonly requestedKerning: boolean;
    readonly hasFrac: boolean;
    readonly hasVert: boolean;
    readonly hasGposMark: boolean;
    readonly zeroMarks: boolean;
    readonly fallbackGlyphClasses: boolean;
    readonly fallbackMarkPositioning: boolean;
    readonly adjustMarkPositioningWhenZeroing: boolean;
    readonly applyGpos: boolean;
    /** True when AAT morx substitutes instead of GSUB. */
    readonly applyMorx: boolean;
    /** Chain flags for morx without user features. */
    readonly aatMap: AatMap;
    readonly applyKerx: boolean;
    readonly applyKern: boolean;
    readonly applyTrak: boolean;
    constructor(font: ShapeFont, direction: Direction, script: number, language: string, features: readonly Feature[]);
    /** True when this plan was made for the same request. */
    matches(direction: Direction, script: number, language: string, features: readonly Feature[]): boolean;
}
