// Glyph lookup as libass does it: the charmap ass_charmap_magic selects, code points remapped by
// ass_font_index_magic, then FT_Get_Char_Index.
import { arabicSimplified, arabicTraditional } from './arabic-charmap.js';
import { libassCharmap } from './font-info.js';
import { codePageEncode, codePageForEncoding } from './mbcs/code-pages.js';
const ARABIC_CHARSET_SIMPLIFIED = 178;
const ARABIC_CHARSET_TRADITIONAL = 179;
const PAN_FAMILY_PICTORIAL = 5;
export class LibassCharmap {
    face;
    /** The selected subtable (FreeType's face->charmap), -1 for none. */
    current;
    firstChar = -1;
    constructor(face) {
        this.face = face;
        this.current = libassCharmap(face);
    }
    get charmap() {
        return this.current;
    }
    /** FT_Set_Charmap. Format 14 subtables are refused, as FreeType does. */
    setCharmap(subtable) {
        const s = this.face.cmap.subtables[subtable];
        if (!s || s.format === 14)
            return false;
        this.current = subtable;
        this.firstChar = -1;
        return true;
    }
    /** Code pages any Microsoft subtable of the face converts through; load them before lookups. */
    codePages() {
        const pages = [];
        for (const s of this.face.cmap.subtables) {
            const page = s.platformId === 3 ? codePageForEncoding(s.encodingId) : 0;
            if (page && !pages.includes(page))
                pages.push(page);
        }
        return pages;
    }
    /** check_glyph_ft: the raw code point in the selected charmap. */
    hasGlyph(codepoint) {
        if (codepoint === 0)
            return true;
        return this.charIndex(codepoint) !== 0;
    }
    /** ass_font_index_magic then FT_Get_Char_Index. 0 when missing. */
    glyphIndex(codepoint) {
        const code = this.indexMagic(codepoint);
        return code === 0 ? 0 : this.charIndex(code);
    }
    /** FT_Get_Char_Index in the selected charmap. */
    charIndex(code) {
        return this.current < 0 ? 0 : this.face.cmap.lookup(this.current, code);
    }
    /** ass_font_index_magic. */
    indexMagic(symbol) {
        const s = this.face.cmap.subtables[this.current];
        if (!s || s.platformId !== 3)
            return symbol;
        switch (s.encodingId) {
            case 0:
                return this.msSymbol(symbol);
            case 1:
                return this.legacySymbol(symbol) ?? symbol;
            case 2:
            case 3:
            case 4:
            case 5:
            case 6:
                return codePageEncode(codePageForEncoding(s.encodingId), symbol);
            default:
                return symbol;
        }
    }
    // convert_unicode_to_legacy_symbol: legacy Arabic fonts flag their charset in fsSelection.
    legacySymbol(symbol) {
        const os2 = this.face.os2;
        if (!os2)
            return undefined;
        const charset = (os2.fsSelection >> 8) & 0xff;
        if (charset === ARABIC_CHARSET_SIMPLIFIED)
            return arabicSimplified(symbol);
        if (charset === ARABIC_CHARSET_TRADITIONAL)
            return arabicTraditional(symbol);
        return undefined;
    }
    // convert_unicode_to_ms_symbol: GDI's offset from the first character of the charmap.
    msSymbol(symbol) {
        const legacy = this.legacySymbol(symbol);
        if (legacy !== undefined)
            return legacy;
        const first = this.firstCharCode();
        let offset;
        switch (first & 0xff00) {
            case 0xf000:
                offset = 0xf000;
                break;
            case 0xe000:
            case 0x0000:
                offset = 0;
                break;
            default:
                offset = (first - 0x20) >>> 0;
                break;
        }
        const os2 = this.face.os2;
        const symbolGlyphSet = offset !== 0 ||
            (os2 !== undefined &&
                os2.panose[0] === PAN_FAMILY_PICTORIAL &&
                (os2.fsSelection & 0xff) === 0);
        if (!symbolGlyphSet)
            return symbol;
        if (symbol <= 0xff)
            return (offset + symbol) >>> 0;
        if (symbol >= 0xf020 && symbol <= 0xf0ff)
            return (offset + (symbol & 0xff)) >>> 0;
        return 0;
    }
    // FT_Get_First_Char: the lowest code with a glyph, 0 when there is none. Symbol cmaps are 16-bit.
    firstCharCode() {
        if (this.firstChar < 0) {
            this.firstChar = 0;
            for (let c = 0; c <= 0xffff; c++) {
                if (this.charIndex(c) !== 0) {
                    this.firstChar = c;
                    break;
                }
            }
        }
        return this.firstChar;
    }
}
