export interface CmapSubtable {
    readonly platformId: number;
    readonly encodingId: number;
    readonly format: number;
    /** Absolute offset of the subtable in the font data. */
    readonly offset: number;
}
/** Result of a format 14 lookup: use the default cmap, no mapping, or this glyph. */
export declare const VARIANT_DEFAULT = -1;
export declare const VARIANT_NONE = -2;
export declare class Cmap {
    readonly subtables: readonly CmapSubtable[];
    /** Index of the subtable FreeType selects by default (find_unicode_charmap), or -1. */
    readonly unicodeIndex: number;
    /** Index of the subtable HarfBuzz shapes with (find_best_subtable), or -1. */
    readonly shapingIndex: number;
    /** Index of the format 14 subtable, or -1. */
    readonly variationIndex: number;
    private readonly view;
    /** The shaping subtable is a Microsoft symbol one (3, 0). */
    readonly shapingSymbol: boolean;
    private readonly numGlyphs;
    private readonly shapingMacRoman;
    static empty(): Cmap;
    constructor(view: DataView, offset: number, length: number, numGlyphs: number);
    private static fits;
    /** Glyph for a codepoint through the default Unicode subtable, 0 when missing. */
    glyphIndex(codepoint: number): number;
    /**
     * Glyph for a codepoint as HarfBuzz maps it (hb_ot_face_cmap_accelerator_t). The id is not
     * checked against the glyph count. 0 when missing.
     */
    shapingGlyph(codepoint: number): number;
    /** Glyph for a character code in one subtable, 0 when missing or out of range. */
    lookup(subtable: number, code: number): number;
    forEachUnicode(fn: (codepoint: number, glyph: number) => void): void;
    forEachSubtable(subtable: number, fn: (code: number, glyph: number) => void): void;
    private raw;
    /** Format 14 lookup: VARIANT_DEFAULT, VARIANT_NONE or a glyph id. */
    variant(codepoint: number, selector: number): number;
    private format2;
    private readonly format4Blocks;
    private format4Cached;
    private format4;
    private trimmed;
    private groups;
    private inDefaultRanges;
    private nonDefault;
    private forEachFormat2;
    private forEachFormat4;
    private forEachTrimmed;
    private forEachGroups;
}
