// cmap subtables, formats 0, 2, 4, 6, 8, 10, 12, 13 and 14.
import { malformed } from './errors.js';
/** Result of a format 14 lookup: use the default cmap, no mapping, or this glyph. */
export const VARIANT_DEFAULT = -1;
export const VARIANT_NONE = -2;
export class Cmap {
    subtables;
    /** Index of the subtable FreeType selects by default (find_unicode_charmap), or -1. */
    unicodeIndex;
    /** Index of the subtable HarfBuzz shapes with (find_best_subtable), or -1. */
    shapingIndex;
    /** Index of the format 14 subtable, or -1. */
    variationIndex;
    view;
    /** The shaping subtable is a Microsoft symbol one (3, 0). */
    shapingSymbol;
    numGlyphs;
    shapingMacRoman;
    static empty() {
        return new Cmap(new DataView(new ArrayBuffer(4)), 0, 4, 0);
    }
    constructor(view, offset, length, numGlyphs) {
        this.view = view;
        this.numGlyphs = numGlyphs;
        if (length < 4)
            throw malformed('cmap', 'table is truncated');
        const count = view.getUint16(offset + 2);
        if (4 + count * 8 > length)
            throw malformed('cmap', 'encoding records are truncated');
        const subtables = [];
        for (let i = 0; i < count; i++) {
            const r = offset + 4 + i * 8;
            const sub = offset + view.getUint32(r + 4);
            if (sub + 2 > offset + length)
                continue;
            // Drop subtables whose fixed-size parts overrun the table, as tt_face_build_cmaps does.
            if (!Cmap.fits(view, sub, offset + length))
                continue;
            subtables.push({
                platformId: view.getUint16(r),
                encodingId: view.getUint16(r + 2),
                format: view.getUint16(sub),
                offset: sub,
            });
        }
        this.subtables = subtables;
        this.unicodeIndex = findUnicode(subtables);
        this.shapingIndex = findShaping(subtables);
        const shaping = subtables[this.shapingIndex];
        this.shapingSymbol = shaping?.platformId === 3 && shaping.encodingId === 0;
        this.shapingMacRoman = shaping?.platformId === 1;
        this.variationIndex = subtables.findIndex((s) => s.format === 14);
    }
    static fits(view, sub, end) {
        const has = (bytes) => sub + bytes <= end;
        switch (view.getUint16(sub)) {
            case 0:
                return has(262);
            case 2: {
                if (!has(518))
                    return false;
                let maxKey = 0;
                for (let hi = 0; hi < 256; hi++) {
                    maxKey = Math.max(maxKey, view.getUint16(sub + 6 + hi * 2) & ~7);
                }
                return has(518 + maxKey + 8);
            }
            case 4:
                return has(14) && has(16 + (view.getUint16(sub + 6) & ~1) * 4);
            case 6:
                return has(10) && has(10 + view.getUint16(sub + 8) * 2);
            case 8:
                return has(8208) && has(8208 + view.getUint32(sub + 8204) * 12);
            case 10:
                return has(20) && has(20 + view.getUint32(sub + 16) * 2);
            case 12:
            case 13:
                return has(16) && has(16 + view.getUint32(sub + 12) * 12);
            case 14:
                return has(10) && has(10 + view.getUint32(sub + 6) * 11);
            default:
                return true;
        }
    }
    /** Glyph for a codepoint through the default Unicode subtable, 0 when missing. */
    glyphIndex(codepoint) {
        return this.unicodeIndex < 0 ? 0 : this.lookup(this.unicodeIndex, codepoint);
    }
    /**
     * Glyph for a codepoint as HarfBuzz maps it (hb_ot_face_cmap_accelerator_t). The id is not
     * checked against the glyph count. 0 when missing.
     */
    shapingGlyph(codepoint) {
        const index = this.shapingIndex;
        if (index < 0)
            return 0;
        if (this.shapingMacRoman) {
            if (codepoint < 0x80)
                return this.raw(index, codepoint);
            const code = MAC_ROMAN.indexOf(codepoint);
            return code < 0 ? 0 : this.raw(index, code + 0x80);
        }
        const g = this.raw(index, codepoint);
        // Symbol fonts repeat U+F000..F0FF at U+0000..00FF, as Windows does.
        if (g === 0 && this.shapingSymbol && codepoint <= 0xff)
            return this.raw(index, codepoint + 0xf000);
        return g;
    }
    /** Glyph for a character code in one subtable, 0 when missing or out of range. */
    lookup(subtable, code) {
        const g = this.raw(subtable, code);
        return g < this.numGlyphs ? g : 0;
    }
    forEachUnicode(fn) {
        this.forEachSubtable(this.unicodeIndex, fn);
    }
    forEachSubtable(subtable, fn) {
        const s = this.subtables[subtable];
        if (!s)
            return;
        const v = this.view;
        const n = this.numGlyphs;
        switch (s.format) {
            case 0:
                for (let cp = 0; cp < 256; cp++) {
                    const g = v.getUint8(s.offset + 6 + cp);
                    if (g > 0 && g < n)
                        fn(cp, g);
                }
                break;
            case 2:
                this.forEachFormat2(s.offset, n, fn);
                break;
            case 4:
                this.forEachFormat4(s.offset, n, fn);
                break;
            case 6:
                this.forEachTrimmed(s.offset + 6, 2, n, fn);
                break;
            case 8:
            case 12:
                this.forEachGroups(s.offset, s.format === 8 ? 8192 + 12 : 12, false, n, fn);
                break;
            case 10:
                this.forEachTrimmed(s.offset + 12, 4, n, fn);
                break;
            case 13:
                this.forEachGroups(s.offset, 12, true, n, fn);
                break;
        }
    }
    raw(subtable, code) {
        const s = this.subtables[subtable];
        if (!s)
            return 0;
        switch (s.format) {
            case 0:
                return code < 256 ? this.view.getUint8(s.offset + 6 + code) : 0;
            case 2:
                return this.format2(s.offset, code);
            case 4:
                return this.format4Cached(subtable, s.offset, code);
            case 6:
                return this.trimmed(s.offset + 6, 2, code);
            case 8:
            case 12:
                return this.groups(s.offset, s.format === 8 ? 8192 + 12 : 12, code, false);
            case 10:
                return this.trimmed(s.offset + 12, 4, code);
            case 13:
                return this.groups(s.offset, 12, code, true);
            default:
                return 0;
        }
    }
    /** Format 14 lookup: VARIANT_DEFAULT, VARIANT_NONE or a glyph id. */
    variant(codepoint, selector) {
        const s = this.subtables[this.variationIndex];
        if (!s)
            return VARIANT_NONE;
        const v = this.view;
        const count = v.getUint32(s.offset + 6);
        let lo = 0;
        let hi = count - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const rec = s.offset + 10 + mid * 11;
            const vs = (v.getUint16(rec) << 8) | v.getUint8(rec + 2);
            if (vs < selector)
                lo = mid + 1;
            else if (vs > selector)
                hi = mid - 1;
            else {
                const defaults = v.getUint32(rec + 3);
                const nonDefaults = v.getUint32(rec + 7);
                if (defaults && this.inDefaultRanges(s.offset + defaults, codepoint)) {
                    return VARIANT_DEFAULT;
                }
                if (nonDefaults)
                    return this.nonDefault(s.offset + nonDefaults, codepoint);
                return VARIANT_NONE;
            }
        }
        return VARIANT_NONE;
    }
    // tt_cmap2_get_subheader and tt_cmap2_char_index.
    format2(base, code) {
        if (code > 0xffff)
            return 0;
        const v = this.view;
        const hi = code >> 8;
        const lo = code & 0xff;
        let sub;
        if (hi === 0) {
            if (v.getUint16(base + 6 + lo * 2) !== 0)
                return 0;
            sub = 0;
        }
        else {
            sub = v.getUint16(base + 6 + hi * 2) & ~7;
            if (sub === 0)
                return 0;
        }
        const at = base + 518 + sub;
        const index = lo - v.getUint16(at);
        const count = v.getUint16(at + 2);
        const delta = v.getInt16(at + 4);
        const rangeOffset = v.getUint16(at + 6);
        if (index < 0 || index >= count || rangeOffset === 0)
            return 0;
        const g = v.getUint16(at + 6 + rangeOffset + index * 2);
        return g === 0 ? 0 : (g + delta) & 0xffff;
    }
    // Blocks of 256 codes of a format 4 subtable, filled from `format4` the first time one is looked up.
    format4Blocks = [];
    format4Cached(subtable, base, code) {
        if (code > 0xffff)
            return 0;
        let blocks = this.format4Blocks[subtable];
        if (!blocks) {
            blocks = new Array(256);
            this.format4Blocks[subtable] = blocks;
        }
        const block = code >> 8;
        let table = blocks[block];
        if (!table) {
            table = new Uint16Array(256);
            try {
                for (let i = 0; i < 256; i++)
                    table[i] = this.format4(base, (block << 8) | i);
            }
            catch (e) {
                if (!(e instanceof RangeError))
                    throw e;
                return this.format4(base, code);
            }
            blocks[block] = table;
        }
        return table[code & 255];
    }
    format4(base, code) {
        if (code > 0xffff)
            return 0;
        const v = this.view;
        const segX2 = v.getUint16(base + 6);
        const ends = base + 14;
        const starts = ends + segX2 + 2;
        const deltas = starts + segX2;
        const ranges = deltas + segX2;
        let lo = 0;
        let hi = (segX2 >> 1) - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const end = v.getUint16(ends + mid * 2);
            if (end < code) {
                lo = mid + 1;
                continue;
            }
            const start = v.getUint16(starts + mid * 2);
            if (start > code) {
                hi = mid - 1;
                continue;
            }
            const delta = v.getInt16(deltas + mid * 2);
            const rangeAt = ranges + mid * 2;
            const rangeOffset = v.getUint16(rangeAt);
            if (rangeOffset === 0)
                return (code + delta) & 0xffff;
            const at = rangeAt + rangeOffset + (code - start) * 2;
            if (at + 2 > v.byteLength)
                return 0;
            const g = v.getUint16(at);
            return g === 0 ? 0 : (g + delta) & 0xffff;
        }
        return 0;
    }
    // Formats 6 and 10: first code and count, then an array of glyph ids.
    trimmed(header, width, code) {
        const v = this.view;
        const first = width === 2 ? v.getUint16(header) : v.getUint32(header);
        const count = width === 2 ? v.getUint16(header + 2) : v.getUint32(header + 4);
        const i = code - first;
        if (i < 0 || i >= count)
            return 0;
        return v.getUint16(header + width * 2 + i * 2);
    }
    // Formats 8, 12 and 13: sorted groups of (start, end, glyph).
    groups(base, headerSize, code, constant) {
        const v = this.view;
        const count = v.getUint32(base + headerSize);
        let lo = 0;
        let hi = count - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const g = base + headerSize + 4 + mid * 12;
            const start = v.getUint32(g);
            const end = v.getUint32(g + 4);
            if (code < start)
                hi = mid - 1;
            else if (code > end)
                lo = mid + 1;
            else {
                const glyph = v.getUint32(g + 8);
                return constant ? glyph : glyph + (code - start);
            }
        }
        return 0;
    }
    inDefaultRanges(at, code) {
        const v = this.view;
        const count = v.getUint32(at);
        let lo = 0;
        let hi = count - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const r = at + 4 + mid * 4;
            const start = (v.getUint16(r) << 8) | v.getUint8(r + 2);
            const extra = v.getUint8(r + 3);
            if (code < start)
                hi = mid - 1;
            else if (code > start + extra)
                lo = mid + 1;
            else
                return true;
        }
        return false;
    }
    nonDefault(at, code) {
        const v = this.view;
        const count = v.getUint32(at);
        let lo = 0;
        let hi = count - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const r = at + 4 + mid * 5;
            const u = (v.getUint16(r) << 8) | v.getUint8(r + 2);
            if (code < u)
                hi = mid - 1;
            else if (code > u)
                lo = mid + 1;
            else
                return v.getUint16(r + 3);
        }
        return VARIANT_NONE;
    }
    forEachFormat2(base, n, fn) {
        const v = this.view;
        if (base + 518 > v.byteLength)
            return;
        for (let hi = 0; hi < 256; hi++) {
            const sub = hi === 0 ? 0 : v.getUint16(base + 6 + hi * 2) & ~7;
            if (hi > 0 && sub === 0)
                continue;
            const at = base + 518 + sub;
            if (at + 8 > v.byteLength)
                continue;
            const first = v.getUint16(at);
            const count = v.getUint16(at + 2);
            const delta = v.getInt16(at + 4);
            const rangeOffset = v.getUint16(at + 6);
            if (rangeOffset === 0)
                continue;
            for (let i = 0; i < count; i++) {
                const lo = first + i;
                if (lo > 0xff)
                    break;
                if (hi === 0 && v.getUint16(base + 6 + lo * 2) !== 0)
                    continue;
                const gAt = at + 6 + rangeOffset + i * 2;
                if (gAt + 2 > v.byteLength)
                    break;
                const raw = v.getUint16(gAt);
                const g = raw === 0 ? 0 : (raw + delta) & 0xffff;
                if (g > 0 && g < n)
                    fn((hi << 8) | lo, g);
            }
        }
    }
    forEachFormat4(base, n, fn) {
        const v = this.view;
        const segX2 = v.getUint16(base + 6);
        const segs = segX2 >> 1;
        const ends = base + 14;
        const starts = ends + segX2 + 2;
        const deltas = starts + segX2;
        const ranges = deltas + segX2;
        for (let s = 0; s < segs; s++) {
            const end = v.getUint16(ends + s * 2);
            const start = v.getUint16(starts + s * 2);
            const delta = v.getInt16(deltas + s * 2);
            const rangeAt = ranges + s * 2;
            const rangeOffset = v.getUint16(rangeAt);
            if (start === 0xffff && end === 0xffff)
                continue;
            for (let code = start; code <= end; code++) {
                let g = 0;
                if (rangeOffset === 0) {
                    g = (code + delta) & 0xffff;
                }
                else {
                    const at = rangeAt + rangeOffset + (code - start) * 2;
                    if (at + 2 > v.byteLength)
                        break;
                    const raw = v.getUint16(at);
                    g = raw === 0 ? 0 : (raw + delta) & 0xffff;
                }
                if (g > 0 && g < n)
                    fn(code, g);
            }
        }
    }
    forEachTrimmed(header, width, n, fn) {
        const v = this.view;
        const first = width === 2 ? v.getUint16(header) : v.getUint32(header);
        const count = width === 2 ? v.getUint16(header + 2) : v.getUint32(header + 4);
        const glyphsAt = header + width * 2;
        for (let i = 0; i < count; i++) {
            const at = glyphsAt + i * 2;
            if (at + 2 > v.byteLength)
                break;
            const g = v.getUint16(at);
            if (g > 0 && g < n)
                fn(first + i, g);
        }
    }
    forEachGroups(base, headerSize, constant, n, fn) {
        const v = this.view;
        const count = v.getUint32(base + headerSize);
        for (let i = 0; i < count; i++) {
            const rec = base + headerSize + 4 + i * 12;
            if (rec + 12 > v.byteLength)
                break;
            const start = v.getUint32(rec);
            const end = Math.min(v.getUint32(rec + 4), 0x10ffff);
            const glyph = v.getUint32(rec + 8);
            if (constant) {
                if (glyph > 0 && glyph < n) {
                    for (let code = start; code <= end; code++)
                        fn(code, glyph);
                }
            }
            else {
                for (let code = start; code <= end; code++) {
                    const g = glyph + (code - start);
                    if (g > 0 && g < n)
                        fn(code, g);
                }
            }
        }
    }
}
// Unicode for Mac Roman codes 0x80 to 0xFF.
// biome-ignore format: table
const MAC_ROMAN = new Uint16Array([
    0x00c4, 0x00c5, 0x00c7, 0x00c9, 0x00d1, 0x00d6, 0x00dc, 0x00e1, 0x00e0, 0x00e2, 0x00e4, 0x00e3,
    0x00e5, 0x00e7, 0x00e9, 0x00e8, 0x00ea, 0x00eb, 0x00ed, 0x00ec, 0x00ee, 0x00ef, 0x00f1, 0x00f3,
    0x00f2, 0x00f4, 0x00f6, 0x00f5, 0x00fa, 0x00f9, 0x00fb, 0x00fc, 0x2020, 0x00b0, 0x00a2, 0x00a3,
    0x00a7, 0x2022, 0x00b6, 0x00df, 0x00ae, 0x00a9, 0x2122, 0x00b4, 0x00a8, 0x2260, 0x00c6, 0x00d8,
    0x221e, 0x00b1, 0x2264, 0x2265, 0x00a5, 0x00b5, 0x2202, 0x2211, 0x220f, 0x03c0, 0x222b, 0x00aa,
    0x00ba, 0x03a9, 0x00e6, 0x00f8, 0x00bf, 0x00a1, 0x00ac, 0x221a, 0x0192, 0x2248, 0x2206, 0x00ab,
    0x00bb, 0x2026, 0x00a0, 0x00c0, 0x00c3, 0x00d5, 0x0152, 0x0153, 0x2013, 0x2014, 0x201c, 0x201d,
    0x2018, 0x2019, 0x00f7, 0x25ca, 0x00ff, 0x0178, 0x2044, 0x20ac, 0x2039, 0x203a, 0xfb01, 0xfb02,
    0x2021, 0x00b7, 0x201a, 0x201e, 0x2030, 0x00c2, 0x00ca, 0x00c1, 0x00cb, 0x00c8, 0x00cd, 0x00ce,
    0x00cf, 0x00cc, 0x00d3, 0x00d4, 0xf8ff, 0x00d2, 0x00da, 0x00db, 0x00d9, 0x0131, 0x02c6, 0x02dc,
    0x00af, 0x02d8, 0x02d9, 0x02da, 0x00b8, 0x02dd, 0x02db, 0x02c7,
]);
const SHAPING_FORMATS = [0, 4, 6, 10, 12, 13];
// (platform, encoding) in HarfBuzz's order: symbol, 32-bit, 16-bit, then Mac Roman.
const SHAPING_ORDER = [3, 0, 3, 10, 0, 6, 0, 4, 3, 1, 0, 3, 0, 2, 0, 1, 0, 0, 1, 0];
function findShaping(subtables) {
    for (let k = 0; k < SHAPING_ORDER.length; k += 2) {
        const i = subtables.findIndex((s) => s.platformId === SHAPING_ORDER[k] &&
            s.encodingId === SHAPING_ORDER[k + 1] &&
            SHAPING_FORMATS.includes(s.format));
        if (i >= 0)
            return i;
    }
    return -1;
}
// FreeType find_unicode_charmap: last UCS-4 subtable, else last Unicode one.
function findUnicode(subtables) {
    for (let i = subtables.length - 1; i >= 0; i--) {
        const s = subtables[i];
        if ((s.platformId === 3 && s.encodingId === 10) || (s.platformId === 0 && s.encodingId === 4)) {
            if (s.format !== 14)
                return i;
        }
    }
    for (let i = subtables.length - 1; i >= 0; i--) {
        const s = subtables[i];
        const unicode = s.platformId === 0 ||
            s.platformId === 2 ||
            (s.platformId === 3 && (s.encodingId === 1 || s.encodingId === 10));
        if (unicode && s.format !== 14)
            return i;
    }
    return -1;
}
