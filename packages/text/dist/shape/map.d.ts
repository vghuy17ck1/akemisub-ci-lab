import { type LayoutHeader } from '../layout.js';
import type { Buffer } from './buffer.js';
import type { ShapeFont } from './font.js';
import type { ShapePlan } from './plan.js';
export declare const GSUB = 0;
export declare const GPOS = 1;
export type TableIndex = 0 | 1;
export declare const F_NONE = 0;
/** Applies to all characters; no mask bits are allocated when the value is 1. */
export declare const F_GLOBAL = 1;
/** Has a fallback implementation, so it gets a mask bit even when the font lacks it. */
export declare const F_HAS_FALLBACK = 2;
/** Do not skip ZWNJ when matching context. */
export declare const F_MANUAL_ZWNJ = 4;
/** Do not skip ZWJ when matching input. */
export declare const F_MANUAL_ZWJ = 8;
export declare const F_MANUAL_JOINERS: number;
export declare const F_GLOBAL_MANUAL_JOINERS: number;
export declare const F_GLOBAL_HAS_FALLBACK: number;
/** If the LangSys lacks the feature, take it from the global feature list. */
export declare const F_GLOBAL_SEARCH = 16;
/** Pick a random alternate. */
export declare const F_RANDOM = 32;
/** Keep lookup application within a syllable. */
export declare const F_PER_SYLLABLE = 64;
export declare const MAX_FEATURE_BITS = 8;
export declare const MAX_FEATURE_VALUE: number;
/** Runs between lookup stages. Returns true when it changed glyph ids. */
export type PauseFn = (plan: ShapePlan, font: ShapeFont, buffer: Buffer) => boolean;
export interface FeatureMap {
    readonly tag: number;
    /** Feature index per table, -1 when the table lacks it. */
    readonly index: readonly [number, number];
    readonly stage: readonly [number, number];
    readonly shift: number;
    readonly mask: number;
    /** Mask of the feature's lowest bit. */
    readonly oneMask: number;
    readonly needsFallback: boolean;
    readonly autoZwnj: boolean;
    readonly autoZwj: boolean;
    readonly random: boolean;
    readonly perSyllable: boolean;
}
export interface LookupMap {
    index: number;
    autoZwnj: boolean;
    autoZwj: boolean;
    random: boolean;
    mask: number;
    perSyllable: boolean;
    featureTag: number;
}
export interface StageMap {
    /** One past the last lookup of this stage. */
    readonly lastLookup: number;
    readonly pause: PauseFn | undefined;
}
export declare class OtMap {
    readonly foundScript: readonly [boolean, boolean];
    /** Chosen script tag per table, 0 when none. */
    readonly chosenScript: readonly [number, number];
    readonly globalMask: number;
    private readonly features;
    readonly lookups: readonly [readonly LookupMap[], readonly LookupMap[]];
    readonly stages: readonly [readonly StageMap[], readonly StageMap[]];
    constructor(foundScript: readonly [boolean, boolean], chosenScript: readonly [number, number], globalMask: number, features: readonly FeatureMap[], lookups: readonly [readonly LookupMap[], readonly LookupMap[]], stages: readonly [readonly StageMap[], readonly StageMap[]]);
    private find;
    mask(featureTag: number): number;
    shift(featureTag: number): number;
    oneMask(featureTag: number): number;
    needsFallback(featureTag: number): boolean;
    /** Feature index in `table`, or -1. */
    featureIndex(table: TableIndex, featureTag: number): number;
    featureStage(table: TableIndex, featureTag: number): number;
    stageStart(table: TableIndex, stage: number): number;
}
export declare class OtMapBuilder {
    /** Set by the planner when only built-in features are present. */
    isSimple: boolean;
    readonly foundScript: [boolean, boolean];
    readonly chosenScript: [number, number];
    private readonly tables;
    private readonly script;
    private readonly langSys;
    private readonly currentStage;
    private infos;
    private readonly stages;
    constructor(gsub: LayoutHeader | undefined, gpos: LayoutHeader | undefined, scriptTags: readonly number[], languageTags: readonly number[]);
    /** True when either table's selected language system lists the feature. */
    hasFeature(featureTag: number): boolean;
    addFeature(featureTag: number, flags: number, value: number): void;
    enableFeature(featureTag: number, flags: number, value: number): void;
    disableFeature(featureTag: number): void;
    addGsubPause(pause?: PauseFn): void;
    addGposPause(pause?: PauseFn): void;
    private addPause;
    /** Tag of feature `index`, or -1 when out of range. */
    private featureTagAt;
    compile(): OtMap;
    /** Per feature info: the feature index in each table's language system, or -1. */
    private findLanguageFeatures;
    private dedupInfos;
    private addLookups;
}
