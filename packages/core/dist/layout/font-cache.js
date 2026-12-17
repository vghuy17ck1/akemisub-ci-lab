// Font lookups the layout repeats every frame, cached so a steady frame does not allocate.
import { hintedAdvance, hintedVerticalAdvance, realDimSize, ShapeFont, VARIANT_DEFAULT, VARIANT_NONE, } from '@akemisub/text';
import { VERTICAL_LOWER_BOUND } from '../ass/tags/state.js';
import { languageName } from '../fonts/font-language.js';
/** FontSet per font description, keyed by the tag program's family string id. */
export class FontSetCache {
    familyId = new Int32Array(16);
    bold = new Uint32Array(16);
    italic = new Uint32Array(16);
    vertical = new Uint8Array(16);
    language = new Uint8Array(16);
    sets = [];
    count = 0;
    /** The sets of the track's descriptions used so far. */
    get used() {
        return this.sets;
    }
    /** Call when the font manager's sets change, such as when font data arrives. */
    clear() {
        this.count = 0;
        this.sets.length = 0;
    }
    /** @frameLoop */
    get(fonts, program, familyId, bold, italic, vertical, language) {
        for (let i = 0; i < this.count; i++) {
            if (this.familyId[i] === familyId &&
                this.bold[i] === bold &&
                this.italic[i] === italic &&
                this.vertical[i] === vertical &&
                this.language[i] === language) {
                return this.sets[i];
            }
        }
        // frame-loop-ignore: first use of a font description
        return this.add(fonts, program, familyId, bold, italic, vertical, language);
    }
    add(fonts, program, familyId, bold, italic, vertical, language) {
        const name = languageName(language);
        const set = fonts.fontSet({
            family: program.getString(familyId),
            bold,
            italic,
            vertical: vertical !== 0,
            ...(name !== undefined && { language: name }),
        });
        // Missing fonts are not cached: their data may still be loading.
        if (!set)
            return undefined;
        const i = this.count;
        if (i === this.familyId.length) {
            const cap = i * 2;
            const familyIds = new Int32Array(cap);
            const bolds = new Uint32Array(cap);
            const italics = new Uint32Array(cap);
            const verticals = new Uint8Array(cap);
            const languages = new Uint8Array(cap);
            familyIds.set(this.familyId);
            bolds.set(this.bold);
            italics.set(this.italic);
            verticals.set(this.vertical);
            languages.set(this.language);
            this.familyId = familyIds;
            this.bold = bolds;
            this.italic = italics;
            this.vertical = verticals;
            this.language = languages;
        }
        this.familyId[i] = familyId;
        this.bold[i] = bold;
        this.italic[i] = italic;
        this.vertical[i] = vertical;
        this.language[i] = language;
        this.sets.push(set);
        this.count = i + 1;
        return set;
    }
}
// libass's HarfBuzz font callbacks (ass_shaper.c): glyphs through ass_font_index_magic and the
// selected charmap, advances from FT_LOAD_DEFAULT metrics cached per glyph, and for @ fonts the
// vertical advance of glyphs first looked up from a code point at or above VERTICAL_LOWER_BOUND.
class LibassFontFuncs {
    static UNSET = 0x7fffffff;
    static ROTATE_UNSET = 2;
    base;
    face;
    charmap;
    size;
    vertical;
    advance;
    rotate;
    constructor(base, charmap, size, vertical) {
        this.base = base;
        this.face = charmap.face;
        this.charmap = charmap;
        this.size = size;
        this.vertical = vertical;
        this.advance = new Int32Array(this.face.numGlyphs).fill(LibassFontFuncs.UNSET);
        this.rotate = new Uint8Array(this.face.numGlyphs).fill(LibassFontFuncs.ROTATE_UNSET);
    }
    /** @frameLoop */
    nominalGlyph(codepoint) {
        const gid = this.charmap.glyphIndex(codepoint);
        if (gid)
            this.touch(codepoint, gid);
        return gid;
    }
    // FT_Face_GetCharVariantIndex works only while a Unicode charmap is selected.
    /** @frameLoop */
    variationGlyph(codepoint, selector) {
        const code = this.charmap.indexMagic(codepoint);
        if (!code || !this.unicodeCharmap())
            return 0;
        const v = this.face.cmap.variant(code, selector);
        if (v === VARIANT_NONE)
            return 0;
        const gid = v === VARIANT_DEFAULT ? this.charmap.charIndex(code) : v;
        if (gid)
            this.touch(codepoint, gid);
        return gid;
    }
    /** @frameLoop */
    hAdvance(glyph) {
        if (glyph >= this.advance.length)
            return 0;
        this.touch(0, glyph);
        return this.advance[glyph];
    }
    /** @frameLoop */
    vAdvance(glyph) {
        return hintedVerticalAdvance(this.face, glyph, this.size);
    }
    /** @frameLoop */
    vOrigin(glyph, out) {
        this.base.vOrigin(glyph, out);
    }
    /** @frameLoop */
    extents(glyph, out) {
        return this.base.extents(glyph, out);
    }
    // get_cached_metrics: the first lookup of a glyph decides whether its advance is rotated.
    /** @frameLoop */
    touch(codepoint, glyph) {
        if (glyph >= this.advance.length || this.rotate[glyph] !== LibassFontFuncs.ROTATE_UNSET)
            return;
        const rotated = this.vertical && codepoint >= VERTICAL_LOWER_BOUND;
        this.rotate[glyph] = rotated ? 1 : 0;
        this.advance[glyph] = rotated
            ? hintedVerticalAdvance(this.face, glyph, this.size)
            : hintedAdvance(this.face, glyph, this.size);
    }
    /** @frameLoop */
    unicodeCharmap() {
        const s = this.face.cmap.subtables[this.charmap.charmap];
        if (!s)
            return false;
        return (s.platformId === 0 || (s.platformId === 3 && (s.encodingId === 1 || s.encodingId === 10)));
    }
}
/** Shaping fonts per FontSet face and size. */
export class ShaperFontCache {
    bySet = new Map();
    nextId = 1;
    clear() {
        this.bySet.clear();
    }
    /** @frameLoop */
    get(set, faceIndex, size) {
        const list = this.bySet.get(set);
        if (list) {
            for (let i = 0; i < list.length; i++) {
                const f = list[i];
                if (f.faceIndex === faceIndex && f.size === size)
                    return f;
            }
        }
        // frame-loop-ignore: first use of a face at a size
        return this.add(set, faceIndex, size);
    }
    add(set, faceIndex, size) {
        const charmap = set.charmaps[faceIndex];
        if (!charmap)
            return undefined;
        const face = charmap.face;
        const metrics = realDimSize(face, size);
        const font = new ShapeFont(face);
        // update_hb_size truncates with >> 16.
        font.setScale(Math.floor((metrics.xScale * face.unitsPerEm) / 65536), Math.floor((metrics.yScale * face.unitsPerEm) / 65536));
        font.setPpem(metrics.xPpem, metrics.yPpem);
        font.funcs = new LibassFontFuncs(font, charmap, metrics, set.desc.vertical);
        const entry = { id: this.nextId++, faceIndex, size, font };
        const list = this.bySet.get(set);
        if (list)
            list.push(entry);
        else
            this.bySet.set(set, [entry]);
        return entry;
    }
}
