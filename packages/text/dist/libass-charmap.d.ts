import type { Face } from './face.js';
export declare class LibassCharmap {
    readonly face: Face;
    /** The selected subtable (FreeType's face->charmap), -1 for none. */
    private current;
    private firstChar;
    constructor(face: Face);
    get charmap(): number;
    /** FT_Set_Charmap. Format 14 subtables are refused, as FreeType does. */
    setCharmap(subtable: number): boolean;
    /** Code pages any Microsoft subtable of the face converts through; load them before lookups. */
    codePages(): number[];
    /** check_glyph_ft: the raw code point in the selected charmap. */
    hasGlyph(codepoint: number): boolean;
    /** ass_font_index_magic then FT_Get_Char_Index. 0 when missing. */
    glyphIndex(codepoint: number): number;
    /** FT_Get_Char_Index in the selected charmap. */
    charIndex(code: number): number;
    /** ass_font_index_magic. */
    indexMagic(symbol: number): number;
    private legacySymbol;
    private msSymbol;
    private firstCharCode;
}
