// Unicode properties the shaper needs, as HarfBuzz defines them. Ported from HarfRust
// harfrust/src/unicode/mod.rs (e55117d); tables come from data.ts.
import { base64Bytes } from '../base64.js';
import { tag } from '../tag.js';
import { DECOMPOSITION, EXTENDED_PICTOGRAPHIC, MIRRORING, RECORDS, SCRIPT_CODES, STAGE1, STAGE2, STAGE3, } from './data.js';
/** General categories in HarfBuzz order. */
export const GC_CONTROL = 0;
export const GC_FORMAT = 1;
export const GC_UNASSIGNED = 2;
export const GC_PRIVATE_USE = 3;
export const GC_SURROGATE = 4;
export const GC_LOWERCASE_LETTER = 5;
export const GC_MODIFIER_LETTER = 6;
export const GC_OTHER_LETTER = 7;
export const GC_TITLECASE_LETTER = 8;
export const GC_UPPERCASE_LETTER = 9;
export const GC_SPACING_MARK = 10;
export const GC_ENCLOSING_MARK = 11;
export const GC_NON_SPACING_MARK = 12;
export const GC_DECIMAL_NUMBER = 13;
export const GC_LETTER_NUMBER = 14;
export const GC_OTHER_NUMBER = 15;
export const GC_CONNECT_PUNCTUATION = 16;
export const GC_DASH_PUNCTUATION = 17;
export const GC_CLOSE_PUNCTUATION = 18;
export const GC_FINAL_PUNCTUATION = 19;
export const GC_INITIAL_PUNCTUATION = 20;
export const GC_OTHER_PUNCTUATION = 21;
export const GC_OPEN_PUNCTUATION = 22;
export const GC_CURRENCY_SYMBOL = 23;
export const GC_MODIFIER_SYMBOL = 24;
export const GC_MATH_SYMBOL = 25;
export const GC_OTHER_SYMBOL = 26;
export const GC_LINE_SEPARATOR = 27;
export const GC_PARAGRAPH_SEPARATOR = 28;
export const GC_SPACE_SEPARATOR = 29;
export function isMarkCategory(gc) {
    return gc === GC_SPACING_MARK || gc === GC_ENCLOSING_MARK || gc === GC_NON_SPACING_MARK;
}
/** Space fallback types (hb_unicode_funcs_t::space_t). */
export const SPACE_NOT = 0;
export const SPACE_EM = 1;
export const SPACE_EM_2 = 2;
export const SPACE_EM_3 = 3;
export const SPACE_EM_4 = 4;
export const SPACE_EM_5 = 5;
export const SPACE_EM_6 = 6;
export const SPACE_EM_16 = 16;
export const SPACE_4_EM_18 = 17;
export const SPACE = 18;
export const SPACE_FIGURE = 19;
export const SPACE_PUNCTUATION = 20;
export const SPACE_NARROW = 21;
function u16(base64) {
    const b = base64Bytes(base64);
    const out = new Uint16Array(b.length >> 1);
    for (let i = 0; i < out.length; i++)
        out[i] = (b[i * 2] ?? 0) | ((b[i * 2 + 1] ?? 0) << 8);
    return out;
}
function u32(base64) {
    const b = base64Bytes(base64);
    const out = new Uint32Array(b.length >> 2);
    const view = new DataView(b.buffer);
    for (let i = 0; i < out.length; i++)
        out[i] = view.getUint32(i * 4, true);
    return out;
}
let cache;
function tables() {
    if (cache)
        return cache;
    const scripts = new Uint32Array(SCRIPT_CODES.length / 4);
    for (let i = 0; i < scripts.length; i++)
        scripts[i] = tag(SCRIPT_CODES.slice(i * 4, i * 4 + 4));
    const decomposition = u32(DECOMPOSITION);
    const composition = new Map();
    for (let i = 0; i < decomposition.length; i += 3) {
        const b = decomposition[i + 2] ?? 0;
        if (b & 0x80000000)
            continue;
        composition.set((decomposition[i + 1] ?? 0) * 0x200000 + b, decomposition[i] ?? 0);
    }
    cache = {
        records: u32(RECORDS),
        stage1: u16(STAGE1),
        stage2: u16(STAGE2),
        stage3: u16(STAGE3),
        scripts,
        mirroring: u32(MIRRORING),
        decomposition,
        composition,
        pictographic: u32(EXTENDED_PICTOGRAPHIC),
    };
    return cache;
}
function record(cp) {
    const t = cache ?? tables();
    if (cp > 0x10ffff)
        return GC_UNASSIGNED;
    const b2 = t.stage1[cp >> 10];
    const b3 = t.stage2[b2 * 32 + ((cp >> 5) & 31)];
    return t.records[t.stage3[b3 * 32 + (cp & 31)]];
}
export function generalCategory(cp) {
    return record(cp) & 31;
}
export function combiningClass(cp) {
    return (record(cp) >> 5) & 255;
}
/** Every ISO 15924 script in the Unicode data, 'Zyyy', 'Zinh' and 'Zzzz' included. */
export function unicodeScripts() {
    const out = [];
    for (let i = 0; i < SCRIPT_CODES.length; i += 4)
        out.push(SCRIPT_CODES.slice(i, i + 4));
    return out;
}
/** Script of a code point as an ISO 15924 tag ('Latn'); 'Zzzz' when unknown. */
export function scriptOf(cp) {
    return (cache ?? tables()).scripts[(record(cp) >> 13) & 255];
}
// Joining types in HarfBuzz hb_arabic_joining_type_t order. C is reported as D.
export const JOINING_U = 0;
export const JOINING_L = 1;
export const JOINING_R = 2;
export const JOINING_D = 3;
export const JOINING_GROUP_ALAPH = 4;
export const JOINING_GROUP_DALATH_RISH = 5;
export const JOINING_T = 6;
/** Not in ArabicShaping.txt: the shaper picks U or T from the general category. */
export const JOINING_X = 7;
/** Joining type from ArabicShaping.txt, as HarfBuzz's arabic table stores it. */
export function joiningType(cp) {
    return cp > 0x10ffff ? JOINING_X : (record(cp) >> 21) & 7;
}
/** Index of `key` in a sorted table with `stride` words per entry, or -1. */
function search(table, stride, key) {
    let lo = 0;
    let hi = table.length / stride - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >>> 1;
        const v = table[mid * stride];
        if (v < key)
            lo = mid + 1;
        else if (v > key)
            hi = mid - 1;
        else
            return mid;
    }
    return -1;
}
/** Bidi mirrored code point, or -1. */
export function mirroring(cp) {
    const t = (cache ?? tables()).mirroring;
    const i = search(t, 2, cp);
    return i < 0 ? -1 : t[i * 2 + 1];
}
export function isExtendedPictographic(cp) {
    const t = (cache ?? tables()).pictographic;
    let lo = 0;
    let hi = t.length / 2 - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >>> 1;
        if (t[mid * 2 + 1] < cp)
            lo = mid + 1;
        else if (t[mid * 2] > cp)
            hi = mid - 1;
        else
            return true;
    }
    return false;
}
const S_BASE = 0xac00;
const L_BASE = 0x1100;
const V_BASE = 0x1161;
const T_BASE = 0x11a7;
const L_COUNT = 19;
const V_COUNT = 21;
const T_COUNT = 28;
const N_COUNT = V_COUNT * T_COUNT;
const S_COUNT = L_COUNT * N_COUNT;
/** Canonical composition of `a` and `b`, or 0. */
export function compose(a, b) {
    if (a >= L_BASE && a < L_BASE + L_COUNT && b >= V_BASE && b < V_BASE + V_COUNT)
        return S_BASE + (a - L_BASE) * N_COUNT + (b - V_BASE) * T_COUNT;
    if (a >= S_BASE &&
        a <= S_BASE + S_COUNT - T_COUNT &&
        b > T_BASE &&
        b < T_BASE + T_COUNT &&
        (a - S_BASE) % T_COUNT === 0)
        return a + (b - T_BASE);
    return (cache ?? tables()).composition.get(a * 0x200000 + b) ?? 0;
}
/**
 * One step of canonical decomposition into out[0] and out[1] (0 for a singleton).
 * Returns false when `cp` does not decompose.
 */
export function decompose(cp, out) {
    const si = cp - S_BASE;
    if (si >= 0 && si < S_COUNT) {
        if (si % T_COUNT !== 0) {
            out[0] = S_BASE + Math.floor(si / T_COUNT) * T_COUNT;
            out[1] = T_BASE + (si % T_COUNT);
        }
        else {
            out[0] = L_BASE + Math.floor(si / N_COUNT);
            out[1] = V_BASE + Math.floor((si % N_COUNT) / T_COUNT);
        }
        return true;
    }
    const t = (cache ?? tables()).decomposition;
    const i = search(t, 3, cp);
    if (i < 0)
        return false;
    out[0] = t[i * 3 + 1];
    out[1] = t[i * 3 + 2] & 0x1fffff;
    return true;
}
// Hebrew, Arabic, Syriac, Telugu, Thai, Lao and Tibetan classes reordered as HarfBuzz does.
const MODIFIED_CCC = {
    10: 22,
    11: 15,
    12: 16,
    13: 17,
    14: 23,
    15: 18,
    16: 19,
    17: 20,
    18: 21,
    19: 14,
    20: 24,
    21: 12,
    22: 25,
    23: 13,
    24: 10,
    25: 11,
    26: 26,
    27: 28,
    28: 29,
    29: 30,
    30: 31,
    31: 32,
    32: 33,
    33: 27,
    84: 4,
    91: 5,
    103: 3,
    130: 132,
    132: 131,
};
const modifiedCcc = new Uint8Array(256);
for (let i = 0; i < 256; i++)
    modifiedCcc[i] = MODIFIED_CCC[i] ?? i;
export function modifiedCombiningClass(cp) {
    if (cp === 0x1a60 || cp === 0x0fc6)
        return 254;
    if (cp === 0x0f39)
        return 127;
    return modifiedCcc[combiningClass(cp)];
}
export function isDefaultIgnorable(cp) {
    const plane = cp >> 16;
    if (plane === 0) {
        switch (cp >> 8) {
            case 0x00:
                return cp === 0x00ad;
            case 0x03:
                return cp === 0x034f;
            case 0x06:
                return cp === 0x061c;
            case 0x17:
                return cp >= 0x17b4 && cp <= 0x17b5;
            case 0x18:
                return cp >= 0x180b && cp <= 0x180f;
            case 0x20:
                return ((cp >= 0x200b && cp <= 0x200f) ||
                    (cp >= 0x202a && cp <= 0x202e) ||
                    (cp >= 0x2060 && cp <= 0x206f));
            case 0xfe:
                return (cp >= 0xfe00 && cp <= 0xfe0f) || cp === 0xfeff;
            case 0xff:
                return cp >= 0xfff0 && cp <= 0xfff8;
            default:
                return false;
        }
    }
    if (plane === 0x01)
        return cp >= 0x1d173 && cp <= 0x1d17a;
    if (plane === 0x0e)
        return cp >= 0xe0000 && cp <= 0xe0fff;
    return false;
}
export function isVariationSelector(cp) {
    return (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0100 && cp <= 0xe01ef);
}
export function spaceFallback(cp) {
    switch (cp) {
        case 0x0020:
        case 0x00a0:
            return SPACE;
        case 0x2000:
        case 0x2002:
            return SPACE_EM_2;
        case 0x2001:
        case 0x2003:
        case 0x3000:
            return SPACE_EM;
        case 0x2004:
            return SPACE_EM_3;
        case 0x2005:
            return SPACE_EM_4;
        case 0x2006:
            return SPACE_EM_6;
        case 0x2007:
            return SPACE_FIGURE;
        case 0x2008:
            return SPACE_PUNCTUATION;
        case 0x2009:
            return SPACE_EM_5;
        case 0x200a:
            return SPACE_EM_16;
        case 0x202f:
            return SPACE_NARROW;
        case 0x205f:
            return SPACE_4_EM_18;
        default:
            return SPACE_NOT;
    }
}
const VERTICAL_FORMS = {
    8211: 0xfe32,
    8212: 0xfe31,
    8229: 0xfe30,
    8230: 0xfe19,
    12289: 0xfe11,
    12290: 0xfe12,
    12296: 0xfe3f,
    12297: 0xfe40,
    12298: 0xfe3d,
    12299: 0xfe3e,
    12300: 0xfe41,
    12301: 0xfe42,
    12302: 0xfe43,
    12303: 0xfe44,
    12304: 0xfe3b,
    12305: 0xfe3c,
    12308: 0xfe39,
    12309: 0xfe3a,
    12310: 0xfe17,
    12311: 0xfe18,
    65103: 0xfe34,
    65281: 0xfe15,
    65288: 0xfe35,
    65289: 0xfe36,
    65292: 0xfe10,
    65306: 0xfe13,
    65307: 0xfe14,
    65311: 0xfe16,
    65339: 0xfe47,
    65341: 0xfe48,
    65343: 0xfe33,
    65371: 0xfe37,
    65373: 0xfe38,
};
/** Vertical presentation form used when the font has no `vert` feature, or -1. */
export function verticalForm(cp) {
    return VERTICAL_FORMS[cp] ?? -1;
}
