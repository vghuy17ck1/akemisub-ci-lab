/** Offsets of a GSUB or GPOS header; 0 when absent. */
export interface LayoutHeader {
    /** View that ends with the table, so a read past it throws instead of returning font data. */
    readonly view: DataView;
    readonly offset: number;
    readonly scriptList: number;
    readonly featureList: number;
    readonly lookupList: number;
    readonly featureVariations: number;
}
export declare function readLayoutHeader(view: DataView, offset: number, length: number, table: string): LayoutHeader;
/** The same bytes, cut off at `end`. Offsets stay absolute. */
export declare function boundedView(view: DataView, end: number): DataView;
/**
 * Walks the script, feature and lookup lists a shape plan reads. A list that runs past the table
 * throws RangeError; lookups are checked later, when they are first applied.
 */
export declare function checkLayoutLists(header: LayoutHeader): void;
/** Reads the last entry of a coverage table, so a truncated one throws RangeError. */
export declare function checkCoverage(view: DataView, coverage: number): void;
/** Reads the last entry of a class definition, so a truncated one throws RangeError. */
export declare function checkClassDef(view: DataView, classDef: number): void;
export declare function recordCount(view: DataView, list: number): number;
export declare function recordTag(view: DataView, list: number, index: number): number;
/** Absolute offset of record `index`, relative to the list itself. */
export declare function recordOffset(view: DataView, list: number, index: number): number;
/** Index of the first record with `tag`, or -1. */
export declare function findRecord(view: DataView, list: number, tag: number): number;
/** Script table: default LangSys offset (0 when absent). LangSys records follow at script + 2. */
export declare function defaultLangSys(view: DataView, script: number): number;
export declare function langSysList(script: number): number;
/** LangSys: required feature index, 0xffff for none. */
export declare function requiredFeatureIndex(view: DataView, langSys: number): number;
export declare function langSysFeatureCount(view: DataView, langSys: number): number;
export declare function langSysFeatureIndex(view: DataView, langSys: number, i: number): number;
/** Feature table: lookup count, then lookup indices after a featureParams offset. */
export declare function featureLookupCount(view: DataView, feature: number): number;
export declare function featureLookupIndex(view: DataView, feature: number, i: number): number;
export declare function lookupCount(view: DataView, lookupList: number): number;
export declare function lookupOffset(view: DataView, lookupList: number, index: number): number;
export declare function lookupType(view: DataView, lookup: number): number;
export declare function lookupFlag(view: DataView, lookup: number): number;
export declare function subtableCount(view: DataView, lookup: number): number;
/** MarkFilteringSet, or -1 when lookupFlag bit 0x10 is clear. */
export declare function markFilteringSet(view: DataView, lookup: number): number;
/** Extension lookup types: 7 in GSUB, 9 in GPOS. */
export declare const GSUB_EXTENSION = 7;
export declare const GPOS_EXTENSION = 9;
/**
 * Absolute offset of subtable `i`, following an Extension subtable to its target.
 * `out[0]` receives the effective lookup type.
 */
export declare function lookupSubtable(view: DataView, lookup: number, i: number, extensionType: number, out: Int32Array): number;
/** Coverage index of `glyph`, or -1 (formats 1 and 2). */
export declare function coverageIndex(view: DataView, coverage: number, glyph: number): number;
/** Class of `glyph` in a ClassDef table (formats 1 and 2); 0 when not listed. */
export declare function classValue(view: DataView, classDef: number, glyph: number): number;
/** Byte size of a ValueRecord with `format`. */
export declare function valueRecordSize(format: number): number;
/**
 * Reads a ValueRecord into out[0..3] as xPlacement, yPlacement, xAdvance, yAdvance in font units,
 * and the device adjustments in pixels at `ppem` into out[4..7]. Device offsets are from `base`.
 */
export declare function readValueRecord(view: DataView, record: number, format: number, base: number, ppem: number, out: Int32Array): void;
/**
 * Anchor into out: [x, y, anchorPoint or -1, xDevicePixels, yDevicePixels] (formats 1 to 3).
 */
export declare function readAnchor(view: DataView, anchor: number, ppem: number, out: Int32Array): void;
/** Device table delta in pixels at `ppem` (HarfBuzz get_delta_pixels); 0 for VariationIndex. */
export declare function devicePixels(view: DataView, device: number, ppem: number): number;
/**
 * FeatureVariations record that applies at the default instance, or -1. Every axis sits at 0, so a
 * condition matches when its range contains 0.
 */
export declare function defaultFeatureVariation(view: DataView, featureVariations: number): number;
/** Substitute feature table for `featureIndex` in FeatureVariations record `record`, or 0. */
export declare function featureSubstitution(view: DataView, featureVariations: number, record: number, featureIndex: number): number;
/** GDEF glyph class values. */
export declare const GLYPH_CLASS_BASE = 1;
export declare const GLYPH_CLASS_LIGATURE = 2;
export declare const GLYPH_CLASS_MARK = 3;
export declare const GLYPH_CLASS_COMPONENT = 4;
/** GDEF table, versions 1.0 to 1.3. */
export declare class Gdef {
    readonly view: DataView;
    readonly glyphClassDef: number;
    readonly attachList: number;
    readonly ligCaretList: number;
    readonly markAttachClassDef: number;
    readonly markGlyphSets: number;
    readonly itemVariationStore: number;
    constructor(view: DataView, offset: number, length: number);
    /** Throws RangeError when a table the shaper reads for every glyph is truncated. */
    check(): void;
    glyphClass(glyph: number): number;
    markAttachClass(glyph: number): number;
    /** True when mark glyph set `set` covers `glyph`. */
    markSetCovers(set: number, glyph: number): boolean;
}
