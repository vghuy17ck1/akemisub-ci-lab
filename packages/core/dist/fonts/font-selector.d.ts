import type { FontDatabase, FontRecord } from './font-database.js';
/** The libass default font provider hooks (fontconfig, CoreText, DirectWrite in native builds). */
export interface FontProvider {
    /** get_substitutions: names to try instead of the requested family, in priority order. */
    substitutions?(family: string): readonly string[] | undefined;
    /** match_fonts: add faces named `name` to the database. Called when no face matched by name. */
    matchFonts?(name: string): void;
    /**
     * get_fallback: a family that has the code point, for a request nothing else satisfied. A plain
     * string counts as a 'fallback' match.
     */
    fallbackFamily?(family: string, codepoint: number, bold: number, italic: number, language?: string): string | FontFallback | undefined;
}
/** A fallback family and where the provider found it. */
export interface FontFallback {
    readonly family: string;
    readonly match: 'fallback' | 'fallback-list' | 'loaded-face';
}
export interface FontSelectorOptions {
    /** ass_set_fonts default family, tried when the requested family has no match. */
    readonly defaultFamily?: string;
    readonly provider?: FontProvider;
}
/** How a face was found, in ass_font_select order. */
export type FontMatch = 'name' | 'default-family' | 'fallback' | 'fallback-list' | 'loaded-face' | 'default-font';
export interface FontSelection {
    readonly record: FontRecord;
    readonly match: FontMatch;
}
export declare class FontSelector {
    /** ass_set_fonts default font path: used as is, without a glyph check. Not in the database. */
    defaultFont: FontRecord | undefined;
    private readonly db;
    private options;
    /** Changes the family tried when a requested family has no match. */
    setDefaultFamily(defaultFamily: string | undefined): void;
    constructor(db: FontDatabase, options?: FontSelectorOptions);
    /**
     * ass_font_select. `bold` and `italic` are libass font description values (400/700 or an exact
     * weight; 0, 100 or another slant). `codepoint` 0 selects without a glyph check. `language`
     * is the event language, passed to the provider's fallback only.
     */
    select(family: string, bold: number, italic: number, codepoint: number, language?: string): FontSelection | undefined;
    /** The face of `family` that is already in the database. No font lookup and no fallback. */
    loaded(family: string, bold: number, italic: number): FontRecord | undefined;
    private namesFor;
    private selectFamily;
    private findFont;
}
export declare function matchesFamilyName(f: FontRecord, family: string): boolean;
export declare function attributesSimilarity(a: Pick<FontRecord, 'weight' | 'styleFlags'>, bold: number, italic: number): number;
/**
 * ass_strcasecmp equality: ASCII-only case folding, compared up to the first U+0000 as libass
 * compares C strings.
 */
export declare function libassStrcasecmp(a: string, b: string): boolean;
