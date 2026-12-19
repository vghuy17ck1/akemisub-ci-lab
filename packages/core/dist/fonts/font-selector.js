// Port of libass ass_fontselect.c: find_font, select_font and ass_font_select.
import { STYLE_BOLD, STYLE_ITALIC } from '@akemisub/text';
import { DEFAULT_FONT_NAME } from './default-font.js';
export class FontSelector {
    /** ass_set_fonts default font path: used as is, without a glyph check. Not in the database. */
    defaultFont;
    db;
    options;
    /** Changes the family tried when a requested family has no match. */
    setDefaultFamily(defaultFamily) {
        const { defaultFamily: _old, ...rest } = this.options;
        this.options = defaultFamily === undefined ? rest : { ...rest, defaultFamily };
    }
    constructor(db, options = {}) {
        this.db = db;
        this.options = options;
    }
    /**
     * ass_font_select. `bold` and `italic` are libass font description values (400/700 or an exact
     * weight; 0, 100 or another slant). `codepoint` 0 selects without a glyph check. `language`
     * is the event language, passed to the provider's fallback only.
     */
    select(family, bold, italic, codepoint, language) {
        const { defaultFamily, provider } = this.options;
        const defaultFont = this.defaultFont;
        if (family !== '') {
            const record = this.selectFamily(family, bold, italic, codepoint);
            if (record)
                return { record, match: 'name' };
        }
        if (defaultFamily !== undefined) {
            const record = this.selectFamily(defaultFamily, bold, italic, codepoint);
            if (record)
                return { record, match: 'default-family' };
        }
        const fallback = provider?.fallbackFamily?.(family === '' ? DEFAULT_FONT_NAME : family, codepoint, bold, italic, language);
        if (fallback !== undefined) {
            // libass also matches the extended family here, which only fontconfig and CoreText set.
            const name = typeof fallback === 'string' ? fallback : fallback.family;
            const record = this.selectFamily(name, bold, italic, codepoint);
            if (record) {
                return { record, match: typeof fallback === 'string' ? 'fallback' : fallback.match };
            }
        }
        if (defaultFont)
            return { record: defaultFont, match: 'default-font' };
        return undefined;
    }
    /** The face of `family` that is already in the database. No font lookup and no fallback. */
    loaded(family, bold, italic) {
        return this.findFont(this.namesFor(family), bold, italic, 0).record;
    }
    namesFor(family) {
        const subs = this.options.provider?.substitutions?.(family);
        return subs && subs.length > 0 ? subs : [family];
    }
    // select_font
    selectFamily(family, bold, italic, codepoint) {
        const provider = this.options.provider;
        const names = this.namesFor(family);
        const found = this.findFont(names, bold, italic, codepoint);
        if (found.record || found.nameMatch || !provider?.matchFonts)
            return found.record;
        for (const name of names)
            provider.matchFonts(name);
        return this.findFont(names, bold, italic, codepoint).record;
    }
    // find_font: the first name in priority order that matches anything wins. Within it, a full
    // name or PostScript match scores 0 and ends the search, a family match scores by attributes.
    findFont(names, bold, italic, codepoint) {
        const records = this.db.records;
        let nameMatch = false;
        let selected;
        let scoreMin = Number.POSITIVE_INFINITY;
        for (const name of names) {
            for (const font of records) {
                let score = Number.POSITIVE_INFINITY;
                if (matchesFamilyName(font, name)) {
                    score = attributesSimilarity(font, bold, italic);
                    nameMatch = true;
                }
                else if (matchesFullOrPostScriptName(font, name)) {
                    score = 0;
                    nameMatch = true;
                }
                // Families often cover more in their regular face than in bold or italic, so a variant
                // without the glyph is skipped instead of ending the search.
                if (score < scoreMin) {
                    if (codepoint !== 0 && !font.coverage.hasGlyph(codepoint))
                        continue;
                    scoreMin = score;
                    selected = font;
                }
                if (score === 0)
                    break;
            }
            if (selected)
                break;
        }
        return { record: selected, nameMatch };
    }
}
// matches_family_name
export function matchesFamilyName(f, family) {
    for (const name of f.families)
        if (libassStrcasecmp(name, family))
            return true;
    return false;
}
// matches_full_or_postscript_name: when only one of the two matches, PostScript-outline faces
// trust the PostScript name and others the full name.
function matchesFullOrPostScriptName(f, fullName) {
    let matchesFullName = false;
    for (const name of f.fullNames) {
        if (libassStrcasecmp(name, fullName)) {
            matchesFullName = true;
            break;
        }
    }
    const matchesPostScript = f.postScriptName !== undefined && libassStrcasecmp(f.postScriptName, fullName);
    if (matchesFullName === matchesPostScript)
        return matchesFullName;
    return f.isPostScript ? matchesPostScript : matchesFullName;
}
// font_attributes_similarity: lower is better.
export function attributesSimilarity(a, bold, italic) {
    // The request weight is a C int holding the unsigned description value.
    const weight = bold | 0;
    let score = 0;
    const aItalic = (a.styleFlags & STYLE_ITALIC) !== 0;
    if (italic !== 0 && !aItalic)
        score += 1;
    else if (italic === 0 && aItalic)
        score += 4;
    let aWeight = a.weight;
    // Faux bold raises the effective weight, unless the face is flagged bold.
    if (weight > a.weight + 150 && (a.styleFlags & STYLE_BOLD) === 0)
        aWeight += 120;
    score += Math.trunc((73 * Math.abs(aWeight - weight)) / 256);
    return score;
}
/**
 * ass_strcasecmp equality: ASCII-only case folding, compared up to the first U+0000 as libass
 * compares C strings.
 */
export function libassStrcasecmp(a, b) {
    for (let i = 0;; i++) {
        let x = i < a.length ? a.charCodeAt(i) : 0;
        let y = i < b.length ? b.charCodeAt(i) : 0;
        if (x !== y) {
            if (x >= 0x41 && x <= 0x5a)
                x += 0x20;
            if (y >= 0x41 && y <= 0x5a)
                y += 0x20;
            if (x !== y)
                return false;
        }
        if (x === 0)
            return true;
    }
}
