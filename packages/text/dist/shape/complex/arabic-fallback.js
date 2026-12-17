// Arabic shaping for fonts without the joining features in GSUB: lookups built from the font's
// presentation form glyphs, or fixed glyph ids for legacy Windows-1256 fonts. Ported from HarfRust
// harfrust/src/ot/shaper/arabic_fallback.rs (e55117d), after HarfBuzz
// hb-ot-shaper-arabic-fallback.hh.
import { tag } from '../../tag.js';
import { TableApplier } from '../lookup.js';
import { GSUB } from '../map.js';
import { LIGATURE_3_TABLE, LIGATURE_MARK_TABLE, LIGATURE_TABLE, SHAPING_TABLE, } from './arabic-table.js';
const IGNORE_MARKS = 0x0008;
const TAG_INIT = tag('init');
const TAG_MEDI = tag('medi');
const TAG_FINA = tag('fina');
const TAG_ISOL = tag('isol');
const TAG_RLIG = tag('rlig');
// Glyph ids that identify a legacy Windows-1256 Arabic font: code point, glyph.
// biome-ignore format: one character per line
const WIN1256_SIGNATURE = [
    0x0627, 199, // alef
    0x0644, 225, // lam
    0x0649, 236, // alef maksura
    0x064a, 237, // yeh
    0x0652, 250, // sukun
];
// Glyph, then its form. Sorted by glyph.
// biome-ignore format: pairs
const WIN1256_INIT = [
    198, 162, 200, 4, 201, 5, 202, 5, 203, 6, 204, 7, 205, 9, 206, 11, 211, 13, 212, 14, 213, 15,
    214, 26, 218, 27, 219, 30, 221, 128, 222, 131, 223, 140, 225, 141, 227, 142, 228, 143, 229, 144,
    236, 154, 237, 154,
];
// biome-ignore format: pairs
const WIN1256_MEDI = [
    165, 170, 178, 179, 180, 185, 198, 162, 200, 4, 201, 5, 202, 5, 203, 6, 204, 7, 205, 9, 206, 11,
    211, 13, 212, 14, 213, 15, 214, 26, 218, 28, 219, 31, 221, 129, 222, 138, 223, 140, 225, 141,
    227, 142, 228, 143, 229, 149, 236, 154, 237, 154, 252, 255,
];
// biome-ignore format: pairs
const WIN1256_FINA = [
    165, 170, 178, 179, 180, 185, 194, 2, 195, 1, 197, 3, 198, 181, 199, 0, 201, 159, 204, 8,
    205, 10, 206, 12, 218, 29, 219, 127, 229, 152, 236, 160, 237, 156, 252, 255,
];
// Two components, then the ligature.
// biome-ignore format: triples
const WIN1256_LAM_ALEF = [225, 199, 165, 225, 195, 178, 225, 194, 180, 225, 197, 252];
// biome-ignore format: triples
const WIN1256_SHADDA = [248, 243, 172, 248, 245, 173, 248, 246, 175];
/** Big-endian writer for the synthesized lookups. */
class Writer {
    bytes = [];
    u16(value) {
        this.bytes.push((value >>> 8) & 0xff, value & 0xff);
    }
    patch(at, value) {
        this.bytes[at] = (value >>> 8) & 0xff;
        this.bytes[at + 1] = value & 0xff;
    }
}
/** Single substitution lookup; `pairs` holds glyph, substitute, sorted by glyph. */
function singleLookup(pairs, flags) {
    const count = pairs.length / 2;
    const w = new Writer();
    // Lookup: type 1, one subtable at offset 8.
    w.u16(1);
    w.u16(flags);
    w.u16(1);
    w.u16(8);
    // SingleSubstFormat2, then its coverage.
    w.u16(2);
    w.u16(6 + count * 2);
    w.u16(count);
    for (let i = 0; i < count; i++)
        w.u16(pairs[i * 2 + 1]);
    w.u16(1);
    w.u16(count);
    for (let i = 0; i < count; i++)
        w.u16(pairs[i * 2]);
    return w.bytes;
}
/**
 * Ligature substitution lookup; `rules` holds `n` components then the ligature per rule, sorted by
 * the first component.
 */
function ligatureLookup(rules, n, flags) {
    const stride = n + 1;
    const total = rules.length / stride;
    const setStarts = [];
    for (let r = 0; r < total; r++)
        if (r === 0 || rules[r * stride] !== rules[(r - 1) * stride])
            setStarts.push(r);
    const w = new Writer();
    w.u16(4);
    w.u16(flags);
    w.u16(1);
    w.u16(8);
    // LigatureSubstFormat1; offsets are patched once their targets are written.
    w.u16(1);
    const coverageAt = w.bytes.length;
    w.u16(0);
    w.u16(setStarts.length);
    const setOffsetsAt = w.bytes.length;
    for (let s = 0; s < setStarts.length; s++)
        w.u16(0);
    w.patch(coverageAt, w.bytes.length - 8);
    w.u16(1);
    w.u16(setStarts.length);
    for (const r of setStarts)
        w.u16(rules[r * stride]);
    for (let s = 0; s < setStarts.length; s++) {
        const first = setStarts[s];
        const last = setStarts[s + 1] ?? total;
        const setAt = w.bytes.length;
        w.patch(setOffsetsAt + s * 2, setAt - 8);
        w.u16(last - first);
        const ligatureOffsetsAt = w.bytes.length;
        for (let r = first; r < last; r++)
            w.u16(0);
        for (let r = first; r < last; r++) {
            w.patch(ligatureOffsetsAt + (r - first) * 2, w.bytes.length - setAt);
            w.u16(rules[r * stride + n]);
            w.u16(n);
            for (let c = 1; c < n; c++)
                w.u16(rules[r * stride + c]);
        }
    }
    return w.bytes;
}
/** Glyph id for a code point when it fits in 16 bits, else -1. */
function glyphOf(font, u) {
    const glyph = font.funcs.nominalGlyph(u);
    return glyph === 0 || glyph > 0xffff ? -1 : glyph;
}
// init, medi, fina and isol forms from the shaping table.
function formLookup(font, form) {
    const pairs = [];
    for (let i = 0; i < SHAPING_TABLE.length; i += 5) {
        const u = SHAPING_TABLE[i + 1 + form];
        if (u === 0)
            continue;
        const glyph = glyphOf(font, SHAPING_TABLE[i]);
        if (glyph < 0)
            continue;
        const substitute = glyphOf(font, u);
        if (substitute < 0 || glyph === substitute)
            continue;
        pairs.push([glyph, substitute]);
    }
    if (pairs.length === 0)
        return undefined;
    // Stable sort, as HarfBuzz does.
    pairs.sort((a, b) => a[0] - b[0]);
    return singleLookup(pairs.flat(), IGNORE_MARKS);
}
function ligaturesLookup(font, table, n, flags) {
    const rules = [];
    const stride = n + 1;
    for (let i = 0; i < table.length; i += stride) {
        const rule = [];
        for (let c = 0; c <= n; c++) {
            const glyph = glyphOf(font, table[i + c]);
            if (glyph < 0)
                break;
            rule.push(glyph);
        }
        if (rule.length === stride)
            rules.push(rule);
    }
    if (rules.length === 0)
        return undefined;
    rules.sort((a, b) => a[0] - b[0]);
    return ligatureLookup(rules.flat(), n, flags);
}
function isWin1256Font(font) {
    for (let i = 0; i < WIN1256_SIGNATURE.length; i += 2)
        if (font.funcs.nominalGlyph(WIN1256_SIGNATURE[i]) !== WIN1256_SIGNATURE[i + 1])
            return false;
    return true;
}
export class ArabicFallbackPlan {
    applier;
    masks;
    constructor(font, buffer, lookups, masks) {
        // A lookup list holding the lookups, read like a font's GSUB. It starts at offset 2, as
        // offset 0 reads as no list.
        const w = new Writer();
        w.u16(0);
        w.u16(lookups.length);
        let offset = 2 + lookups.length * 2;
        for (const lookup of lookups) {
            w.u16(offset);
            offset += lookup.length;
        }
        for (const lookup of lookups)
            w.bytes.push(...lookup);
        const view = new DataView(Uint8Array.from(w.bytes).buffer);
        const header = {
            view,
            offset: 0,
            scriptList: 0,
            featureList: 0,
            lookupList: 2,
            featureVariations: 0,
        };
        this.applier = new TableApplier(GSUB, font, header, buffer);
        this.masks = Uint32Array.from(masks);
    }
    /** The plan for a font, or null when it has none of the forms. */
    static create(plan, font, buffer) {
        return (ArabicFallbackPlan.unicode(plan, font, buffer) ??
            ArabicFallbackPlan.win1256(plan, font, buffer));
    }
    static unicode(plan, font, buffer) {
        const lookups = [];
        const masks = [];
        // Feature tags in the order HarfBuzz applies them, with what each lookup holds.
        const features = [TAG_INIT, TAG_MEDI, TAG_FINA, TAG_ISOL, TAG_RLIG, TAG_RLIG, TAG_RLIG];
        for (let i = 0; i < features.length; i++) {
            const mask = plan.map.oneMask(features[i]);
            if (mask === 0)
                continue;
            let lookup;
            if (i < 4)
                lookup = formLookup(font, i);
            else if (i === 4)
                lookup = ligaturesLookup(font, LIGATURE_3_TABLE, 3, IGNORE_MARKS);
            else if (i === 5)
                lookup = ligaturesLookup(font, LIGATURE_TABLE, 2, IGNORE_MARKS);
            else
                lookup = ligaturesLookup(font, LIGATURE_MARK_TABLE, 2, 0);
            if (!lookup)
                continue;
            lookups.push(lookup);
            masks.push(mask);
        }
        return lookups.length > 0 ? new ArabicFallbackPlan(font, buffer, lookups, masks) : null;
    }
    static win1256(plan, font, buffer) {
        if (!isWin1256Font(font))
            return null;
        const lookups = [];
        const masks = [];
        const add = (mask, lookup) => {
            if (mask === 0)
                return;
            lookups.push(lookup);
            masks.push(mask);
        };
        const rlig = plan.map.oneMask(TAG_RLIG);
        add(rlig, ligatureLookup(WIN1256_LAM_ALEF, 2, IGNORE_MARKS));
        add(plan.map.oneMask(TAG_INIT), singleLookup(WIN1256_INIT, IGNORE_MARKS));
        add(plan.map.oneMask(TAG_MEDI), singleLookup(WIN1256_MEDI, IGNORE_MARKS));
        add(plan.map.oneMask(TAG_FINA), singleLookup(WIN1256_FINA, IGNORE_MARKS));
        add(rlig, ligatureLookup(WIN1256_SHADDA, 2, 0));
        return lookups.length > 0 ? new ArabicFallbackPlan(font, buffer, lookups, masks) : null;
    }
    apply(buffer) {
        const applier = this.applier;
        const ctx = applier.ctx;
        ctx.reset(buffer);
        ctx.autoZwj = true;
        ctx.autoZwnj = true;
        ctx.random = false;
        ctx.perSyllable = false;
        for (let i = 0; i < this.masks.length; i++) {
            const lookup = applier.lookups.get(i);
            if (!lookup)
                continue;
            ctx.lookupIndex = i;
            ctx.setLookupMask(this.masks[i]);
            applier.applyString(lookup, i);
        }
    }
}
