// Thai and Lao shaper: Sara Am decomposition, and PUA fallback forms for Thai fonts without
// GSUB. Ported from HarfRust harfrust/src/ot/shaper/thai.rs (e55117d), after HarfBuzz
// hb-ot-shaper-thai.cc.
import { tag } from '../../tag.js';
import { GC_NON_SPACING_MARK } from '../../unicode/unicode.js';
import { SCRATCH_HAS_CONTINUATIONS, UPROPS_CONTINUATION, UPROPS_GC, } from '../buffer.js';
import { GSUB } from '../map.js';
import { NORMALIZATION_AUTO, ZERO_WIDTH_MARKS_BY_GDEF_LATE } from './shaper.js';
const TAG_THAI = tag('Thai');
// Consonant types.
const NC = 0;
const AC = 1;
const RC = 2;
const DC = 3;
const NOT_CONSONANT = 4;
function consonantType(u) {
    if (u === 0x0e1b || u === 0x0e1d || u === 0x0e1f)
        return AC;
    if (u === 0x0e0d || u === 0x0e10)
        return RC;
    if (u === 0x0e0e || u === 0x0e0f)
        return DC;
    if (u >= 0x0e01 && u <= 0x0e2e)
        return NC;
    return NOT_CONSONANT;
}
// Mark types.
const AV = 0;
const BV = 1;
const T = 2;
const NOT_MARK = 3;
function markType(u) {
    if (u === 0x0e31 || (u >= 0x0e34 && u <= 0x0e37) || u === 0x0e47 || u === 0x0e4d || u === 0x0e4e)
        return AV;
    if (u >= 0x0e38 && u <= 0x0e3a)
        return BV;
    if (u >= 0x0e48 && u <= 0x0e4c)
        return T;
    return NOT_MARK;
}
// Actions: shift the mark down, left or down-left, or remove the base's descender.
const NOP = 0;
const SD = 1;
const SL = 2;
const SDL = 3;
const RD = 4;
// Character, Windows PUA, Mac PUA.
// biome-ignore format: one mapping per line
const SD_MAPPINGS = [
    0x0e48, 0xf70a, 0xf88b, // mai ek
    0x0e49, 0xf70b, 0xf88e, // mai tho
    0x0e4a, 0xf70c, 0xf891, // mai tri
    0x0e4b, 0xf70d, 0xf894, // mai chattawa
    0x0e4c, 0xf70e, 0xf897, // thanthakhat
    0x0e38, 0xf718, 0xf89b, // sara u
    0x0e39, 0xf719, 0xf89c, // sara uu
    0x0e3a, 0xf71a, 0xf89d, // phinthu
];
// biome-ignore format: one mapping per line
const SDL_MAPPINGS = [
    0x0e48, 0xf705, 0xf88c, // mai ek
    0x0e49, 0xf706, 0xf88f, // mai tho
    0x0e4a, 0xf707, 0xf892, // mai tri
    0x0e4b, 0xf708, 0xf895, // mai chattawa
    0x0e4c, 0xf709, 0xf898, // thanthakhat
];
// biome-ignore format: one mapping per line
const SL_MAPPINGS = [
    0x0e48, 0xf713, 0xf88a, // mai ek
    0x0e49, 0xf714, 0xf88d, // mai tho
    0x0e4a, 0xf715, 0xf890, // mai tri
    0x0e4b, 0xf716, 0xf893, // mai chattawa
    0x0e4c, 0xf717, 0xf896, // thanthakhat
    0x0e31, 0xf710, 0xf884, // mai han-akat
    0x0e34, 0xf701, 0xf885, // sara i
    0x0e35, 0xf702, 0xf886, // sara ii
    0x0e36, 0xf703, 0xf887, // sara ue
    0x0e37, 0xf704, 0xf888, // sara uee
    0x0e47, 0xf712, 0xf889, // maitaikhu
    0x0e4d, 0xf711, 0xf899, // nikhahit
];
// biome-ignore format: one mapping per line
const RD_MAPPINGS = [
    0x0e0d, 0xf70f, 0xf89a, // yo ying
    0x0e10, 0xf700, 0xf89e, // tho than
];
function puaShape(u, action, font) {
    let mappings;
    if (action === SD)
        mappings = SD_MAPPINGS;
    else if (action === SL)
        mappings = SL_MAPPINGS;
    else if (action === SDL)
        mappings = SDL_MAPPINGS;
    else if (action === RD)
        mappings = RD_MAPPINGS;
    else
        return u;
    for (let i = 0; i < mappings.length; i += 3) {
        if (mappings[i] !== u)
            continue;
        const win = mappings[i + 1];
        if (font.funcs.nominalGlyph(win) !== 0)
            return win;
        const mac = mappings[i + 2];
        if (font.funcs.nominalGlyph(mac) !== 0)
            return mac;
        break;
    }
    return u;
}
// Above states: how full the space above the base is, T0 to T3.
const ABOVE_START_STATE = [0, 1, 0, 0, 3]; // by consonant type
// Per state and mark type (AV, BV, T): action, next state.
// biome-ignore format: one state per line
const ABOVE_STATE_MACHINE = [
    NOP, 3, NOP, 0, SD, 3, // T0
    SL, 2, NOP, 1, SDL, 2, // T1
    NOP, 3, NOP, 2, SL, 3, // T2
    NOP, 3, NOP, 3, NOP, 3, // T3
];
// Below states: no descender, removable descender, strict descender.
const BELOW_START_STATE = [0, 0, 1, 2, 2];
// biome-ignore format: one state per line
const BELOW_STATE_MACHINE = [
    NOP, 0, NOP, 2, NOP, 0, // B0
    NOP, 1, RD, 2, NOP, 1, // B1
    NOP, 2, SD, 2, NOP, 2, // B2
];
function puaShaping(font, b) {
    let above = ABOVE_START_STATE[NOT_CONSONANT];
    let below = BELOW_START_STATE[NOT_CONSONANT];
    let base = 0;
    for (let i = 0; i < b.len; i++) {
        const u = b.glyph[i];
        const mt = markType(u);
        if (mt === NOT_MARK) {
            const ct = consonantType(u);
            above = ABOVE_START_STATE[ct];
            below = BELOW_START_STATE[ct];
            base = i;
            continue;
        }
        const a = (above * 3 + mt) * 2;
        const c = (below * 3 + mt) * 2;
        const aboveAction = ABOVE_STATE_MACHINE[a];
        const belowAction = BELOW_STATE_MACHINE[c];
        above = ABOVE_STATE_MACHINE[a + 1];
        below = BELOW_STATE_MACHINE[c + 1];
        // At least one of the two actions is NOP.
        const action = aboveAction !== NOP ? aboveAction : belowAction;
        b.unsafeToBreak(base, i);
        const target = action === RD ? base : i;
        b.glyph[target] = puaShape(b.glyph[target], action, font);
    }
}
function isAboveBaseMark(u) {
    const v = u & ~0x80;
    return ((v >= 0x0e34 && v <= 0x0e37) || (v >= 0x0e47 && v <= 0x0e4e) || v === 0x0e31 || v === 0x0e3b);
}
/** Moves the Nikhahit output at `end - 2` before the above-base marks ahead of it. */
function moveNikhahit(b, end) {
    const nikhahit = end - 2;
    // A mark with ccc 0, so its width is zeroed.
    const v = b.ovar2[nikhahit];
    b.ovar2[nikhahit] = (v & 0xffff0000) | GC_NON_SPACING_MARK | (v & 0xff & ~UPROPS_GC);
    let start = nikhahit;
    while (start > 0 && isAboveBaseMark(b.oglyph[start - 1]))
        start--;
    if (start < nikhahit) {
        b.mergeOutClusters(start, end);
        for (let k = nikhahit; k > start; k--)
            b.swapOut(k, k - 1);
    }
    return start;
}
// Sara Am becomes Nikhahit plus Sara Aa, with the Nikhahit moved over above-base marks.
// Lao code points are the Thai ones plus 0x80.
function preprocessText(plan, font, b) {
    b.clearOutput();
    b.idx = 0;
    while (b.idx < b.len && b.successful) {
        const u = b.glyph[b.idx];
        if ((u & ~0x80) !== 0x0e33) {
            b.nextGlyph();
            continue;
        }
        b.outputGlyph(u - 0x0e33 + 0x0e4d);
        const prev = b.outLen - 1;
        b.ovar2[prev] = b.ovar2[prev] | UPROPS_CONTINUATION;
        b.scratchFlags |= SCRATCH_HAS_CONTINUATIONS;
        b.replaceGlyph(u - 1);
        if (!b.successful)
            break;
        const end = b.outLen;
        const start = moveNikhahit(b, end);
        // Nikhahit is combining, so merge with the cluster before it.
        if (start !== 0)
            b.mergeOutGraphemeClusters(start - 1, end);
    }
    b.sync();
    // Thai fonts without Thai GSUB get the PUA forms.
    if (plan.script === TAG_THAI && !plan.map.foundScript[GSUB])
        puaShaping(font, b);
}
export const THAI_SHAPER = {
    normalizationPreference: NORMALIZATION_AUTO,
    preprocessText,
    gposTag: 0,
    zeroWidthMarks: ZERO_WIDTH_MARKS_BY_GDEF_LATE,
    fallbackPosition: false,
};
