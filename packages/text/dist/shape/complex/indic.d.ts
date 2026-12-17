import { type Buffer } from '../buffer.js';
import type { ShapeFont } from '../font.js';
import { LookupTable } from '../lookup.js';
import { type OtMap } from '../map.js';
import type { ShapePlan } from '../plan.js';
import { type ComplexShaper } from './shaper.js';
import { SyllableRun } from './syllabic.js';
export declare const OT_X = 0;
export declare const OT_C = 1;
export declare const OT_V = 2;
export declare const OT_N = 3;
export declare const OT_H = 4;
export declare const OT_ZWNJ = 5;
export declare const OT_ZWJ = 6;
export declare const OT_M = 7;
export declare const OT_SM = 8;
export declare const OT_A = 9;
export declare const OT_PLACEHOLDER = 10;
export declare const OT_DOTTEDCIRCLE = 11;
export declare const OT_RS = 12;
export declare const OT_MPST = 13;
export declare const OT_REPHA = 14;
export declare const OT_RA = 15;
export declare const OT_CM = 16;
export declare const OT_SYMBOL = 17;
export declare const OT_CS = 18;
/** Flag of a category; 0 for categories past 31, like HarfBuzz FLAG_UNSAFE. */
export declare function flag(category: number): number;
interface IndicConfig {
    readonly hasOldSpec: boolean;
    readonly virama: number;
    readonly rephPos: number;
    readonly rephMode: number;
    readonly blwfMode: number;
}
/** GSUB lookups of one feature's stage, for would-substitute tests. */
declare class WouldSubstituteFeature {
    private readonly map;
    private readonly zeroContext;
    private readonly start;
    private readonly end;
    constructor(map: OtMap, featureTag: number, zeroContext: boolean);
    wouldSubstitute(lookups: LookupTable | null, b: Buffer, glyphs: Uint32Array, count: number): boolean;
}
export declare class IndicPlan {
    readonly config: IndicConfig;
    readonly isOldSpec: boolean;
    readonly rphf: WouldSubstituteFeature;
    readonly pref: WouldSubstituteFeature;
    readonly blwf: WouldSubstituteFeature;
    readonly pstf: WouldSubstituteFeature;
    readonly vatu: WouldSubstituteFeature;
    readonly masks: Uint32Array<ArrayBuffer>;
    /** The font's GSUB lookups, for would-substitute tests; null without GSUB. */
    readonly lookups: LookupTable | null;
    readonly run: SyllableRun;
    readonly glyphs: Uint32Array<ArrayBuffer>;
    constructor(plan: ShapePlan, font: ShapeFont);
    /** Whether `feature` would substitute the glyph pair `a`, `b`. */
    pair(feature: WouldSubstituteFeature, buf: Buffer, a: number, b: number): boolean;
}
export declare function isConsonant(b: Buffer, i: number): boolean;
export declare const INDIC_SHAPER: ComplexShaper;
export {};
