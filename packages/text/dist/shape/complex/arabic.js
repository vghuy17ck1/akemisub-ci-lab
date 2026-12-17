// Arabic, Syriac and other joining scripts: joining forms, 'stch' stretching and modifier mark
// reordering. Ported from HarfRust harfrust/src/ot/shaper/arabic.rs (e55117d), after HarfBuzz
// hb-ot-shaper-arabic.cc.
import { tag } from '../../tag.js';
import { GC_CURRENCY_SYMBOL, GC_DECIMAL_NUMBER, GC_ENCLOSING_MARK, GC_FORMAT, GC_LETTER_NUMBER, GC_MATH_SYMBOL, GC_MODIFIER_LETTER, GC_MODIFIER_SYMBOL, GC_NON_SPACING_MARK, GC_OTHER_LETTER, GC_OTHER_NUMBER, GC_OTHER_SYMBOL, GC_PRIVATE_USE, GC_SPACING_MARK, GC_UNASSIGNED, generalCategory, JOINING_R, JOINING_T, JOINING_U, JOINING_X, joiningType, } from '../../unicode/unicode.js';
import { DIRECTION_RTL, GPROPS_MULTIPLIED, isDefaultIgnorableInfo, ligComp, modifiedCcc, UPROPS_GC, } from '../buffer.js';
import { F_HAS_FALLBACK, F_MANUAL_ZWJ, F_NONE } from '../map.js';
import { ArabicFallbackPlan } from './arabic-fallback.js';
import { NORMALIZATION_AUTO, ZERO_WIDTH_MARKS_BY_GDEF_LATE, } from './shaper.js';
const TAG_ARAB = tag('Arab');
const TAG_MONG = tag('Mong');
const TAG_STCH = tag('stch');
const TAG_CCMP = tag('ccmp');
const TAG_LOCL = tag('locl');
const TAG_RLIG = tag('rlig');
const TAG_CALT = tag('calt');
const TAG_RCLT = tag('rclt');
const TAG_LIGA = tag('liga');
const TAG_CLIG = tag('clig');
const TAG_MSET = tag('mset');
// Indexed by action; fin2, fin3 and med2 are Syriac.
const FEATURES = [
    tag('isol'),
    tag('fina'),
    tag('fin2'),
    tag('fin3'),
    tag('medi'),
    tag('med2'),
    tag('init'),
];
const SYRIAC_FEATURE = [false, false, true, true, false, true, false];
// Actions, kept in the shaper's auxiliary byte (bits 24-31 of var2).
const ISOL = 0;
const FINA = 1;
const FIN2 = 2;
const FIN3 = 3;
const MEDI = 4;
const MED2 = 5;
const INIT = 6;
const NONE = 7;
// The same byte marks the pieces 'stch' multiplied.
const STRETCHING_FIXED = 8;
const STRETCHING_REPEATING = 9;
// Set when 'stch' multiplied a glyph (HB_BUFFER_SCRATCH_FLAG_SHAPER0).
const SCRATCH_ARABIC_HAS_STCH = 0x01000000;
// Per state and joining type (U, L, R, D, Alaph, Dalath Rish): action for the previous
// character, action for this one, next state.
// biome-ignore format: one state per line
const STATE_TABLE = [
    NONE, NONE, 0, NONE, ISOL, 2, NONE, ISOL, 1, NONE, ISOL, 2, NONE, ISOL, 1, NONE, ISOL, 6,
    NONE, NONE, 0, NONE, ISOL, 2, NONE, ISOL, 1, NONE, ISOL, 2, NONE, FIN2, 5, NONE, ISOL, 6,
    NONE, NONE, 0, NONE, ISOL, 2, INIT, FINA, 1, INIT, FINA, 3, INIT, FINA, 4, INIT, FINA, 6,
    NONE, NONE, 0, NONE, ISOL, 2, MEDI, FINA, 1, MEDI, FINA, 3, MEDI, FINA, 4, MEDI, FINA, 6,
    NONE, NONE, 0, NONE, ISOL, 2, MED2, ISOL, 1, MED2, ISOL, 2, MED2, FIN2, 5, MED2, ISOL, 6,
    NONE, NONE, 0, NONE, ISOL, 2, ISOL, ISOL, 1, ISOL, ISOL, 2, ISOL, FIN2, 5, ISOL, ISOL, 6,
    NONE, NONE, 0, NONE, ISOL, 2, NONE, ISOL, 1, NONE, ISOL, 2, NONE, FIN3, 5, NONE, ISOL, 6,
];
const WORD_CATEGORIES = (1 << GC_UNASSIGNED) |
    (1 << GC_PRIVATE_USE) |
    (1 << GC_MODIFIER_LETTER) |
    (1 << GC_OTHER_LETTER) |
    (1 << GC_SPACING_MARK) |
    (1 << GC_ENCLOSING_MARK) |
    (1 << GC_NON_SPACING_MARK) |
    (1 << GC_DECIMAL_NUMBER) |
    (1 << GC_LETTER_NUMBER) |
    (1 << GC_OTHER_NUMBER) |
    (1 << GC_CURRENCY_SYMBOL) |
    (1 << GC_MODIFIER_SYMBOL) |
    (1 << GC_MATH_SYMBOL) |
    (1 << GC_OTHER_SYMBOL);
const TRANSPARENT_CATEGORIES = (1 << GC_NON_SPACING_MARK) | (1 << GC_ENCLOSING_MARK) | (1 << GC_FORMAT);
// Modifier combining marks from UAX #53.
function isModifierCombiningMark(u) {
    switch (u) {
        case 0x0654:
        case 0x0655:
        case 0x0658:
        case 0x06dc:
        case 0x06e3:
        case 0x06e7:
        case 0x06e8:
        case 0x08ca:
        case 0x08cb:
        case 0x08cd:
        case 0x08ce:
        case 0x08cf:
        case 0x08d3:
        case 0x08f3:
            return true;
        default:
            return false;
    }
}
// Modified classes below every Arabic class, folded back to 220 and 230 by fallback positioning.
const CCC22 = 25;
const CCC26 = 26;
export class ArabicPlan {
    /** Mask per action; NONE and the stretching values get 0. */
    masks = new Uint32Array(10);
    doFallback;
    hasStch;
    fallback;
    constructor(plan) {
        this.hasStch = plan.map.oneMask(TAG_STCH) !== 0;
        let doFallback = plan.script === TAG_ARAB;
        for (let i = 0; i < FEATURES.length; i++) {
            const feature = FEATURES[i];
            this.masks[i] = plan.map.oneMask(feature);
            doFallback &&= SYRIAC_FEATURE[i] || plan.map.needsFallback(feature);
        }
        this.doFallback = doFallback;
    }
    /** The fallback lookups, built the first time a run needs them; null when the font has none. */
    fallbackPlan(plan, font, b) {
        if (this.fallback === undefined)
            this.fallback = ArabicFallbackPlan.create(plan, font, b);
        return this.fallback;
    }
}
function action(b, i) {
    return b.var2[i] >>> 24;
}
function setAction(b, i, value) {
    b.var2[i] = ((b.var2[i] & 0x00ffffff) | (value << 24)) >>> 0;
}
function isStch(a) {
    return a === STRETCHING_FIXED || a === STRETCHING_REPEATING;
}
function joiningTypeOf(u, gc) {
    const type = joiningType(u);
    if (type !== JOINING_X)
        return type;
    return (1 << gc) & TRANSPARENT_CATEGORIES ? JOINING_T : JOINING_U;
}
function collectFeatures(planner) {
    // Pauses between the joining forms follow the order of the spec. The pause before 'rlig' is
    // needed, as is the one after 'calt' (HarfBuzz issue 505).
    const map = planner.map;
    map.enableFeature(TAG_STCH, F_NONE, 1);
    map.addGsubPause(recordStch);
    map.enableFeature(TAG_CCMP, F_MANUAL_ZWJ, 1);
    map.enableFeature(TAG_LOCL, F_MANUAL_ZWJ, 1);
    map.addGsubPause();
    for (let i = 0; i < FEATURES.length; i++) {
        const hasFallback = planner.script === TAG_ARAB && !SYRIAC_FEATURE[i];
        map.addFeature(FEATURES[i], F_MANUAL_ZWJ | (hasFallback ? F_HAS_FALLBACK : 0), 1);
        map.addGsubPause();
    }
    map.addGsubPause();
    // In Arabic a ZWJ also means "do not ligate".
    map.enableFeature(TAG_RLIG, F_MANUAL_ZWJ | F_HAS_FALLBACK, 1);
    if (planner.script === TAG_ARAB)
        map.addGsubPause(fallbackShape);
    map.enableFeature(TAG_CALT, F_MANUAL_ZWJ, 1);
    if (!map.hasFeature(TAG_RCLT))
        map.addGsubPause();
    map.enableFeature(TAG_LIGA, F_MANUAL_ZWJ, 1);
    map.enableFeature(TAG_CLIG, F_MANUAL_ZWJ, 1);
    map.enableFeature(TAG_MSET, F_MANUAL_ZWJ, 1);
}
function joining(b) {
    let prev = -1;
    let state = 0;
    for (let k = 0; k < b.preContextLength; k++) {
        const c = b.preContext[k];
        const type = joiningTypeOf(c, generalCategory(c));
        if (type === JOINING_T)
            continue;
        state = STATE_TABLE[(state * 6 + type) * 3 + 2];
        break;
    }
    for (let i = 0; i < b.len; i++) {
        const type = joiningTypeOf(b.glyph[i], b.var2[i] & UPROPS_GC);
        if (type === JOINING_T) {
            setAction(b, i, NONE);
            continue;
        }
        const entry = (state * 6 + type) * 3;
        const prevAction = STATE_TABLE[entry];
        if (prevAction !== NONE && prev >= 0) {
            setAction(b, prev, prevAction);
            b.safeToInsertTatweel(prev, i + 1);
        }
        else if (prev >= 0) {
            if (type >= JOINING_R || (state >= 2 && state <= 5))
                b.unsafeToConcat(prev, i + 1);
        }
        else if (type >= JOINING_R) {
            b.unsafeToConcat(0, i + 1);
        }
        setAction(b, i, STATE_TABLE[entry + 1]);
        prev = i;
        state = STATE_TABLE[entry + 2];
    }
    for (let k = 0; k < b.postContextLength; k++) {
        const c = b.postContext[k];
        const type = joiningTypeOf(c, generalCategory(c));
        if (type === JOINING_T)
            continue;
        const prevAction = STATE_TABLE[(state * 6 + type) * 3];
        if (prevAction !== NONE && prev >= 0) {
            setAction(b, prev, prevAction);
            b.safeToInsertTatweel(prev, b.len);
        }
        else if (state >= 2 && state <= 5 && prev >= 0) {
            b.unsafeToConcat(prev, b.len);
        }
        break;
    }
}
/** Mongolian free variation selectors take the action of the character before them. */
function mongolianVariationSelectors(b) {
    for (let i = 1; i < b.len; i++) {
        const u = b.glyph[i];
        if ((u >= 0x180b && u <= 0x180d) || u === 0x180f)
            setAction(b, i, action(b, i - 1));
    }
}
/** Joining actions to feature masks; the Universal Shaping Engine shares it. */
export function setupArabicMasks(data, script, b) {
    joining(b);
    if (script === TAG_MONG)
        mongolianVariationSelectors(b);
    for (let i = 0; i < b.len; i++)
        b.mask[i] = (b.mask[i] | data.masks[action(b, i)]) >>> 0;
}
function setupMasks(plan, _font, b) {
    setupArabicMasks(plan.data, plan.script, b);
}
function fallbackShape(plan, font, b) {
    const data = plan.data;
    if (!data.doFallback)
        return false;
    data.fallbackPlan(plan, font, b)?.apply(b);
    return true;
}
// 'stch' was just applied: record what it multiplied for stretching after positioning.
function recordStch(plan, _font, b) {
    if (!plan.data.hasStch)
        return false;
    let has = false;
    for (let i = 0; i < b.len; i++) {
        const v1 = b.var1[i];
        if ((v1 & GPROPS_MULTIPLIED) === 0)
            continue;
        setAction(b, i, ligComp(v1) % 2 !== 0 ? STRETCHING_REPEATING : STRETCHING_FIXED);
        has = true;
    }
    if (has)
        b.scratchFlags |= SCRATCH_ARABIC_HAS_STCH;
    return false;
}
function copyGlyph(b, from, to) {
    b.glyph[to] = b.glyph[from];
    b.mask[to] = b.mask[from];
    b.cluster[to] = b.cluster[from];
    b.var1[to] = b.var1[from];
    b.var2[to] = b.var2[from];
    b.xAdvance[to] = b.xAdvance[from];
    b.yAdvance[to] = b.yAdvance[from];
    b.xOffset[to] = b.xOffset[from];
    b.yOffset[to] = b.yOffset[from];
}
// Two passes: measure how many glyphs the stretching adds, then cut them in from the end.
function applyStchPasses(font, b, rtl) {
    let extra = 0;
    for (let step = 0; step < 2; step++) {
        const cut = step === 1;
        const newLen = b.len + extra;
        let i = b.len;
        let j = newLen;
        while (i !== 0) {
            if (!isStch(action(b, i - 1))) {
                if (cut)
                    copyGlyph(b, i - 1, --j);
                i--;
                continue;
            }
            let wTotal = 0;
            let wFixed = 0;
            let wRepeating = 0;
            let nRepeating = 0;
            const end = i;
            while (i !== 0 && isStch(action(b, i - 1))) {
                i--;
                const width = font.funcs.hAdvance(b.glyph[i]);
                if (action(b, i) === STRETCHING_FIXED)
                    wFixed += width;
                else {
                    wRepeating += width;
                    nRepeating++;
                }
            }
            const start = i;
            let context = i;
            while (context !== 0) {
                const k = context - 1;
                const v2 = b.var2[k];
                if (isStch(action(b, k)) ||
                    !(isDefaultIgnorableInfo(b.var1[k], v2) ||
                        (1 << (v2 & UPROPS_GC)) & WORD_CATEGORIES))
                    break;
                context--;
                wTotal += b.xAdvance[context];
            }
            i++;
            // Extra repeats of each repeating tile.
            let nCopies = 0;
            let wRemaining = wTotal - wFixed;
            if (wRemaining > wRepeating && wRepeating > 0)
                nCopies = Math.trunc(wRemaining / wRepeating) - 1;
            // One more repeat squeezed together can fit better.
            let overlap = 0;
            const shortfall = wRemaining - wRepeating * (nCopies + 1);
            if (shortfall > 0 && nRepeating > 0) {
                nCopies++;
                const excess = (nCopies + 1) * wRepeating - wRemaining;
                if (excess > 0) {
                    overlap = Math.trunc(excess / (nCopies * nRepeating));
                    wRemaining = 0;
                }
            }
            if (!cut) {
                extra += nCopies * nRepeating;
            }
            else {
                b.unsafeToBreak(context, end);
                let xOffset = Math.trunc(wRemaining / 2);
                for (let k = end; k > start; k--) {
                    const src = k - 1;
                    const width = font.funcs.hAdvance(b.glyph[src]);
                    const repeat = action(b, src) === STRETCHING_REPEATING ? 1 + nCopies : 1;
                    b.xAdvance[src] = 0;
                    for (let n = 0; n < repeat; n++) {
                        if (rtl) {
                            xOffset -= width;
                            if (n > 0)
                                xOffset += overlap;
                        }
                        b.xOffset[src] = xOffset;
                        copyGlyph(b, src, --j);
                        if (!rtl) {
                            xOffset += width;
                            if (n > 0)
                                xOffset -= overlap;
                        }
                    }
                }
            }
            i--;
        }
        if (!cut) {
            if (!b.ensure(b.len + extra))
                break;
        }
        else {
            b.len = newLen;
        }
    }
}
function postprocessGlyphs(_plan, font, b) {
    if ((b.scratchFlags & SCRATCH_ARABIC_HAS_STCH) === 0)
        return;
    const rtl = b.direction === DIRECTION_RTL;
    if (!rtl)
        b.reverse();
    applyStchPasses(font, b, rtl);
    if (!rtl)
        b.reverse();
}
/** Moves modifier combining marks (UAX #53) to the front of their class run. */
function reorderMarks(_plan, b, start, end) {
    let i = start;
    for (let pass = 0; pass < 2; pass++) {
        const cc = pass === 0 ? 220 : 230;
        while (i < end && modifiedCcc(b.var2[i]) < cc)
            i++;
        if (i === end)
            break;
        if (modifiedCcc(b.var2[i]) > cc)
            continue;
        let j = i;
        while (j < end &&
            modifiedCcc(b.var2[j]) === cc &&
            isModifierCombiningMark(b.glyph[j]))
            j++;
        if (i === j)
            continue;
        b.mergeClusters(start, j);
        // Rotate [start, j) left by i - start.
        for (let n = 0; n < i - start; n++)
            for (let k = start; k + 1 < j; k++)
                b.swap(k, k + 1);
        // Renumber so the sequence stays sorted for the CGJ check in the normalizer.
        const newStart = start + j - i;
        const newCc = cc === 220 ? CCC22 : CCC26;
        for (let k = start; k < newStart; k++)
            b.setModifiedCcc(k, newCc);
        start = newStart;
        i = j;
    }
}
export const ARABIC_SHAPER = {
    collectFeatures,
    createData: (plan) => new ArabicPlan(plan),
    postprocessGlyphs,
    normalizationPreference: NORMALIZATION_AUTO,
    setupMasks,
    gposTag: 0,
    reorderMarks,
    zeroWidthMarks: ZERO_WIDTH_MARKS_BY_GDEF_LATE,
    fallbackPosition: true,
};
