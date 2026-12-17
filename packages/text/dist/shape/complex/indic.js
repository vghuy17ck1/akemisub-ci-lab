// Indic shaper for Devanagari, Bengali, Gurmukhi, Gujarati, Oriya, Tamil, Telugu, Kannada, Malayalam
// and Sinhala. Ported from HarfRust harfrust/src/ot/shaper/indic.rs (e55117d), after HarfBuzz
// hb-ot-shaper-indic.cc.
import { tag } from '../../tag.js';
import { compose as composeUnicode, decompose as decomposeUnicode, GC_FORMAT, GC_NON_SPACING_MARK, generalCategory, isMarkCategory, } from '../../unicode/unicode.js';
import { GPROPS_LIGATED, GPROPS_MULTIPLIED, GPROPS_SUBSTITUTED, UPROPS_GC, } from '../buffer.js';
import { LookupTable } from '../lookup.js';
import { findSyllablesIndic } from '../machines/indic-machine.js';
import { F_GLOBAL, F_GLOBAL_MANUAL_JOINERS, F_MANUAL_JOINERS, F_PER_SYLLABLE, GSUB, } from '../map.js';
import { indicCategories } from './indic-table.js';
import { NORMALIZATION_COMPOSED_DIACRITICS_NO_SHORT_CIRCUIT, ZERO_WIDTH_MARKS_NONE, } from './shaper.js';
import { categoryOf, clearSyllables, insertDottedCircles, limitSyllableLength, nextSyllable, positionOf, SyllableRun, setCategory, setPosition, setSyllable, syllableOf, unsafeToBreakSyllables, } from './syllabic.js';
import { preprocessVowelConstraints } from './vowel-constraints.js';
// Categories, shared with the Khmer and Myanmar shapers.
export const OT_X = 0;
export const OT_C = 1;
export const OT_V = 2;
export const OT_N = 3;
export const OT_H = 4;
export const OT_ZWNJ = 5;
export const OT_ZWJ = 6;
export const OT_M = 7;
export const OT_SM = 8;
export const OT_A = 9;
export const OT_PLACEHOLDER = 10;
export const OT_DOTTEDCIRCLE = 11;
export const OT_RS = 12;
export const OT_MPST = 13;
export const OT_REPHA = 14;
export const OT_RA = 15;
export const OT_CM = 16;
export const OT_SYMBOL = 17;
export const OT_CS = 18;
// Positions.
const POS_START = 0;
const POS_RA_TO_BECOME_REPH = 1;
const POS_PRE_M = 2;
const POS_PRE_C = 3;
const POS_BASE_C = 4;
const POS_AFTER_MAIN = 5;
const POS_BEFORE_SUB = 7;
const POS_BELOW_C = 8;
const POS_AFTER_SUB = 9;
const POS_BEFORE_POST = 10;
const POS_POST_C = 11;
const POS_AFTER_POST = 12;
const POS_SMVD = 13;
const POS_END = 14;
const BROKEN_CLUSTER = 4;
/** Flag of a category; 0 for categories past 31, like HarfBuzz FLAG_UNSAFE. */
export function flag(category) {
    return category < 32 ? 1 << category : 0;
}
const CONSONANT_FLAGS = flag(OT_C) |
    flag(OT_CS) |
    flag(OT_RA) |
    flag(OT_CM) |
    flag(OT_V) |
    flag(OT_PLACEHOLDER) |
    flag(OT_DOTTEDCIRCLE);
const JOINER_FLAGS = flag(OT_ZWJ) | flag(OT_ZWNJ);
const MATRA_FLAGS = flag(OT_M) | flag(OT_MPST);
// Features in the order HarfBuzz applies them; the first 11 one stage each.
const FEATURES = [
    [tag('nukt'), F_GLOBAL_MANUAL_JOINERS | F_PER_SYLLABLE],
    [tag('akhn'), F_GLOBAL_MANUAL_JOINERS | F_PER_SYLLABLE],
    [tag('rphf'), F_MANUAL_JOINERS | F_PER_SYLLABLE],
    [tag('rkrf'), F_GLOBAL_MANUAL_JOINERS | F_PER_SYLLABLE],
    [tag('pref'), F_MANUAL_JOINERS | F_PER_SYLLABLE],
    [tag('blwf'), F_MANUAL_JOINERS | F_PER_SYLLABLE],
    [tag('abvf'), F_MANUAL_JOINERS | F_PER_SYLLABLE],
    [tag('half'), F_MANUAL_JOINERS | F_PER_SYLLABLE],
    [tag('pstf'), F_MANUAL_JOINERS | F_PER_SYLLABLE],
    [tag('vatu'), F_GLOBAL_MANUAL_JOINERS | F_PER_SYLLABLE],
    [tag('cjct'), F_GLOBAL_MANUAL_JOINERS | F_PER_SYLLABLE],
    [tag('init'), F_MANUAL_JOINERS | F_PER_SYLLABLE],
    [tag('pres'), F_GLOBAL_MANUAL_JOINERS | F_PER_SYLLABLE],
    [tag('abvs'), F_GLOBAL_MANUAL_JOINERS | F_PER_SYLLABLE],
    [tag('blws'), F_GLOBAL_MANUAL_JOINERS | F_PER_SYLLABLE],
    [tag('psts'), F_GLOBAL_MANUAL_JOINERS | F_PER_SYLLABLE],
    [tag('haln'), F_GLOBAL_MANUAL_JOINERS | F_PER_SYLLABLE],
];
const BASIC_FEATURES = 11;
// Indexes into FEATURES.
const RPHF = 2;
const PREF = 4;
const BLWF = 5;
const ABVF = 6;
const HALF = 7;
const PSTF = 8;
const INIT = 11;
const REPH_MODE_IMPLICIT = 0; // Ra,H
const REPH_MODE_EXPLICIT = 1; // Ra,H,ZWJ
const REPH_MODE_LOG_REPHA = 2; // encoded repha
const BLWF_MODE_PRE_AND_POST = 0;
const BLWF_MODE_POST_ONLY = 1;
const TAG_DEVA = tag('Deva');
const TAG_KNDA = tag('Knda');
const TAG_MLYM = tag('Mlym');
const TAG_TAML = tag('Taml');
function indicConfig(script) {
    switch (script) {
        case TAG_DEVA:
            return config(true, 0x094d, POS_BEFORE_POST, REPH_MODE_IMPLICIT, BLWF_MODE_PRE_AND_POST);
        case tag('Beng'):
            return config(true, 0x09cd, POS_AFTER_SUB, REPH_MODE_IMPLICIT, BLWF_MODE_PRE_AND_POST);
        case tag('Guru'):
            return config(true, 0x0a4d, POS_BEFORE_SUB, REPH_MODE_IMPLICIT, BLWF_MODE_PRE_AND_POST);
        case tag('Gujr'):
            return config(true, 0x0acd, POS_BEFORE_POST, REPH_MODE_IMPLICIT, BLWF_MODE_PRE_AND_POST);
        case tag('Orya'):
            return config(true, 0x0b4d, POS_AFTER_MAIN, REPH_MODE_IMPLICIT, BLWF_MODE_PRE_AND_POST);
        case TAG_TAML:
            return config(true, 0x0bcd, POS_AFTER_POST, REPH_MODE_IMPLICIT, BLWF_MODE_PRE_AND_POST);
        case tag('Telu'):
            return config(true, 0x0c4d, POS_AFTER_POST, REPH_MODE_EXPLICIT, BLWF_MODE_POST_ONLY);
        case TAG_KNDA:
            return config(true, 0x0ccd, POS_AFTER_POST, REPH_MODE_IMPLICIT, BLWF_MODE_POST_ONLY);
        case TAG_MLYM:
            return config(true, 0x0d4d, POS_AFTER_MAIN, REPH_MODE_LOG_REPHA, BLWF_MODE_PRE_AND_POST);
        case tag('Sinh'):
            return config(false, 0x0dca, POS_AFTER_POST, REPH_MODE_EXPLICIT, BLWF_MODE_PRE_AND_POST);
        default:
            return config(false, 0, POS_BEFORE_POST, REPH_MODE_IMPLICIT, BLWF_MODE_PRE_AND_POST);
    }
}
function config(hasOldSpec, virama, rephPos, rephMode, blwfMode) {
    return { hasOldSpec, virama, rephPos, rephMode, blwfMode };
}
/** GSUB lookups of one feature's stage, for would-substitute tests. */
class WouldSubstituteFeature {
    map;
    zeroContext;
    start;
    end;
    constructor(map, featureTag, zeroContext) {
        this.map = map;
        this.zeroContext = zeroContext;
        const stage = map.featureStage(GSUB, featureTag);
        if (stage < 0) {
            this.start = 0;
            this.end = 0;
        }
        else {
            this.start = map.stageStart(GSUB, stage);
            this.end = map.stages[GSUB][stage].lastLookup;
        }
    }
    wouldSubstitute(lookups, b, glyphs, count) {
        if (!lookups)
            return false;
        const entries = this.map.lookups[GSUB];
        for (let i = this.start; i < this.end; i++) {
            if (!b.chargeOps(1))
                return false;
            const entry = entries[i];
            if (entry && lookups.wouldApply(entry.index, glyphs, count, this.zeroContext))
                return true;
        }
        return false;
    }
}
export class IndicPlan {
    config;
    isOldSpec;
    rphf;
    pref;
    blwf;
    pstf;
    vatu;
    masks = new Uint32Array(FEATURES.length);
    /** The font's GSUB lookups, for would-substitute tests; null without GSUB. */
    lookups;
    run = new SyllableRun();
    glyphs = new Uint32Array(3);
    constructor(plan, font) {
        const map = plan.map;
        this.config = indicConfig(plan.script);
        const chosen = map.chosenScript[GSUB];
        this.isOldSpec = this.config.hasOldSpec && (chosen === 0 || (chosen & 0xff) !== 0x32);
        // Zero-context matching for new-spec and single-spec scripts. Malayalam allows context in
        // both specs; Bengali new-spec does not. HarfBuzz keeps this heuristic as Windows does.
        const zeroContext = this.isOldSpec && plan.script !== TAG_MLYM;
        for (let i = 0; i < FEATURES.length; i++) {
            const [featureTag, flags] = FEATURES[i];
            this.masks[i] = flags & F_GLOBAL ? 0 : map.oneMask(featureTag);
        }
        this.rphf = new WouldSubstituteFeature(map, tag('rphf'), zeroContext);
        this.pref = new WouldSubstituteFeature(map, tag('pref'), zeroContext);
        this.blwf = new WouldSubstituteFeature(map, tag('blwf'), zeroContext);
        this.pstf = new WouldSubstituteFeature(map, tag('pstf'), zeroContext);
        this.vatu = new WouldSubstituteFeature(map, tag('vatu'), zeroContext);
        const gsub = font.gsub;
        // Errors are reported by the shaping table; this copy only reads it.
        this.lookups = gsub ? new LookupTable(GSUB, gsub.view, gsub, []) : null;
    }
    /** Whether `feature` would substitute the glyph pair `a`, `b`. */
    pair(feature, buf, a, b) {
        this.glyphs[0] = a;
        this.glyphs[1] = b;
        return feature.wouldSubstitute(this.lookups, buf, this.glyphs, 2);
    }
}
function isOneOf(b, i, flags) {
    // A ligated glyph matches nothing.
    if (b.var1[i] & GPROPS_LIGATED)
        return false;
    return (flag(categoryOf(b, i)) & flags) !== 0;
}
function isJoiner(b, i) {
    return isOneOf(b, i, JOINER_FLAGS);
}
export function isConsonant(b, i) {
    return isOneOf(b, i, CONSONANT_FLAGS);
}
function isHalant(b, i) {
    return isOneOf(b, i, flag(OT_H));
}
function ligatedAndDidntMultiply(b, i) {
    const v1 = b.var1[i];
    return (v1 & GPROPS_LIGATED) !== 0 && (v1 & GPROPS_MULTIPLIED) === 0;
}
function collectFeatures(planner) {
    const map = planner.map;
    // Before any lookup applies.
    map.addGsubPause(setupSyllables);
    map.enableFeature(tag('locl'), F_PER_SYLLABLE, 1);
    // The Indic specs do not require ccmp, but its uses come first.
    map.enableFeature(tag('ccmp'), F_PER_SYLLABLE, 1);
    map.addGsubPause(initialReordering);
    for (let i = 0; i < BASIC_FEATURES; i++) {
        const [featureTag, flags] = FEATURES[i];
        map.addFeature(featureTag, flags, 1);
        map.addGsubPause();
    }
    map.addGsubPause(finalReordering);
    for (let i = BASIC_FEATURES; i < FEATURES.length; i++) {
        const [featureTag, flags] = FEATURES[i];
        map.addFeature(featureTag, flags, 1);
    }
}
function overrideFeatures(planner) {
    planner.map.disableFeature(tag('liga'));
    planner.map.addGsubPause(clearSyllables);
}
function decompose(_plan, _font, ab, out) {
    switch (ab) {
        case 0x0931: // Devanagari letter rra
        case 0x09dc: // Bengali letter rra, https://github.com/harfbuzz/harfbuzz/issues/779
        case 0x09dd: // Bengali letter rha
        case 0x0b94: // Tamil letter au
            return false;
        default:
            return decomposeUnicode(ab, out);
    }
}
function compose(_plan, _font, a, b) {
    // Keeps split matras apart.
    if (isMarkCategory(generalCategory(a)))
        return 0;
    // A composition exclusion that is recomposed.
    if (a === 0x09af && b === 0x09bc)
        return 0x09df;
    return composeUnicode(a, b);
}
// Categories and positions are kept now; masks are set in the reordering pauses.
function setupMasks(_plan, _font, b) {
    for (let i = 0; i < b.len; i++) {
        const value = indicCategories(b.glyph[i]);
        setCategory(b, i, value & 0xff);
        setPosition(b, i, value >>> 8);
    }
}
function setupSyllables(plan, _font, b) {
    const run = plan.data.run;
    run.load(b);
    const broken = findSyllablesIndic(run.categories, b.len, run.syllables, run.machine);
    run.store(b, broken);
    limitSyllableLength(b);
    unsafeToBreakSyllables(b);
    return false;
}
function initialReordering(plan, font, b) {
    const indic = plan.data;
    updateConsonantPositions(indic, font, b);
    const inserted = insertDottedCircles(font, b, BROKEN_CLUSTER, OT_DOTTEDCIRCLE, OT_REPHA, POS_END);
    // Inserted dotted circles can push a piece over the limit again.
    limitSyllableLength(b);
    let start = 0;
    let end = nextSyllable(b, 0);
    while (start < b.len) {
        const kind = syllableOf(b, start) & 0x0f;
        // Consonant, vowel, standalone and broken: vowels and placeholders act as consonants.
        if (kind <= 2 || kind === BROKEN_CLUSTER)
            initialReorderingConsonantSyllable(indic, b, start, end);
        start = end;
        end = nextSyllable(b, start);
    }
    return inserted;
}
function updateConsonantPositions(indic, font, b) {
    if (indic.config.virama === 0)
        return;
    const virama = font.funcs.nominalGlyph(indic.config.virama);
    if (virama === 0)
        return;
    for (let i = 0; i < b.len; i++) {
        if (positionOf(b, i) === POS_BASE_C)
            setPosition(b, i, consonantPositionFromOt(indic, b, b.glyph[i], virama));
    }
}
// Old-spec fonts match Consonant,Virama and new-spec Virama,Consonant, but some fonts copied
// old-spec lookups into new-spec tables, so both orders are tried. Vatu too:
// https://github.com/harfbuzz/harfbuzz/issues/1587
function consonantPositionFromOt(indic, b, consonant, virama) {
    if (indic.pair(indic.blwf, b, virama, consonant) ||
        indic.pair(indic.blwf, b, consonant, virama) ||
        indic.pair(indic.vatu, b, virama, consonant) ||
        indic.pair(indic.vatu, b, consonant, virama))
        return POS_BELOW_C;
    if (indic.pair(indic.pstf, b, virama, consonant) || indic.pair(indic.pstf, b, consonant, virama))
        return POS_POST_C;
    if (indic.pair(indic.pref, b, virama, consonant) || indic.pair(indic.pref, b, consonant, virama))
        return POS_POST_C;
    return POS_BASE_C;
}
// https://docs.microsoft.com/en-us/typography/script-development/devanagari
function initialReorderingConsonantSyllable(indic, b, start, end) {
    const masks = indic.masks;
    const rephMode = indic.config.rephMode;
    // Kannada Ra,H,ZWJ behaves like Ra,ZWJ,H for legacy usage.
    // https://github.com/harfbuzz/harfbuzz/issues/435#issuecomment-335560167
    if (b.script === TAG_KNDA &&
        start + 3 <= end &&
        isOneOf(b, start, flag(OT_RA)) &&
        isOneOf(b, start + 1, flag(OT_H)) &&
        isOneOf(b, start + 2, flag(OT_ZWJ))) {
        b.mergeClusters(start + 1, start + 3);
        b.swap(start + 1, start + 2);
    }
    // 1. Find the base consonant.
    let base = end;
    let hasReph = false;
    let limit = start;
    if (masks[RPHF] !== 0 &&
        start + 3 <= end &&
        ((rephMode === REPH_MODE_IMPLICIT && !isJoiner(b, start + 2)) ||
            (rephMode === REPH_MODE_EXPLICIT && categoryOf(b, start + 2) === OT_ZWJ))) {
        // See if Ra,H (or Ra,H,ZWJ) matches rphf.
        const glyphs = indic.glyphs;
        glyphs[0] = b.glyph[start];
        glyphs[1] = b.glyph[start + 1];
        glyphs[2] = rephMode === REPH_MODE_EXPLICIT ? b.glyph[start + 2] : 0;
        const formsReph = indic.rphf.wouldSubstitute(indic.lookups, b, glyphs, 2) ||
            (rephMode === REPH_MODE_EXPLICIT && indic.rphf.wouldSubstitute(indic.lookups, b, glyphs, 3));
        if (formsReph) {
            limit += 2;
            while (limit < end && isJoiner(b, limit))
                limit++;
            base = start;
            hasReph = true;
        }
    }
    else if (rephMode === REPH_MODE_LOG_REPHA && categoryOf(b, start) === OT_REPHA) {
        limit += 1;
        while (limit < end && isJoiner(b, limit))
            limit++;
        base = start;
        hasReph = true;
    }
    // From the end, move back to a consonant without a below- or post-base form, or the first one.
    let i = end;
    let seenBelow = false;
    for (;;) {
        i--;
        if (isConsonant(b, i)) {
            const pos = positionOf(b, i);
            if (pos !== POS_BELOW_C && (pos !== POS_POST_C || seenBelow)) {
                base = i;
                break;
            }
            if (pos === POS_BELOW_C)
                seenBelow = true;
            base = i;
        }
        else if (start < i && categoryOf(b, i) === OT_ZWJ && categoryOf(b, i - 1) === OT_H) {
            // ZWJ after a halant asks for a half form and stops the search.
            break;
        }
        if (i <= limit)
            break;
    }
    // Without another consonant, Ra does not form reph and becomes the base.
    if (hasReph && base === start && limit - base <= 2)
        hasReph = false;
    // 2 and 3: normalization already decomposed matras and put nukta first.
    for (let k = start; k < base; k++)
        setPosition(b, k, Math.min(POS_PRE_C, positionOf(b, k)));
    if (base < end)
        setPosition(b, base, POS_BASE_C);
    if (hasReph)
        setPosition(b, start, POS_RA_TO_BECOME_REPH);
    // Old-spec moves the first post-base halant after the last consonant. Kannada does so only
    // when no halant follows that consonant already.
    if (indic.isOldSpec) {
        const disallowDoubleHalants = b.script === TAG_KNDA;
        for (let k = base + 1; k < end; k++) {
            if (categoryOf(b, k) !== OT_H)
                continue;
            let j = end - 1;
            while (j > k) {
                if (isConsonant(b, j) || (disallowDoubleHalants && categoryOf(b, j) === OT_H))
                    break;
                j--;
            }
            if (categoryOf(b, j) !== OT_H && j > k)
                b.rotateLeft(k, j + 1);
            break;
        }
    }
    // Misc marks move with the previous character.
    let lastPos = POS_START;
    for (let k = start; k < end; k++) {
        const category = categoryOf(b, k);
        const attached = flag(category) &
            (flag(OT_ZWJ) | flag(OT_ZWNJ) | flag(OT_N) | flag(OT_RS) | flag(OT_CM) | flag(OT_H));
        if (attached !== 0) {
            let pos = lastPos;
            if (category === OT_H && pos === POS_PRE_M) {
                // Uniscribe leaves the halant out of a left matra's move.
                for (let j = k; j > start; j--) {
                    const prev = positionOf(b, j - 1);
                    if (prev !== POS_PRE_M) {
                        pos = prev;
                        break;
                    }
                }
            }
            setPosition(b, k, pos);
        }
        else if (positionOf(b, k) !== POS_SMVD) {
            if (category === OT_MPST && k > start && categoryOf(b, k - 1) === OT_SM)
                setPosition(b, k - 1, positionOf(b, k));
            lastPos = positionOf(b, k);
        }
    }
    // Post-base consonants own what lies between them and the last consonant or matra.
    let last = base;
    for (let k = base + 1; k < end; k++) {
        if (isConsonant(b, k)) {
            const pos = positionOf(b, k);
            for (let j = last + 1; j < k; j++)
                if (positionOf(b, j) < POS_SMVD)
                    setPosition(b, j, pos);
            last = k;
        }
        else if (flag(categoryOf(b, k)) & MATRA_FLAGS) {
            last = k;
        }
    }
    // The syllable byte holds each glyph's original index during the sort.
    const syllable = syllableOf(b, start);
    for (let k = start; k < end; k++)
        setSyllable(b, k, (k - start) & 0xff);
    // Stable insertion sort by position.
    for (let k = start + 1; k < end; k++) {
        const pos = positionOf(b, k);
        let j = k;
        while (j > start && positionOf(b, j - 1) > pos)
            j--;
        if (j < k)
            b.rotateRight(j, k + 1);
    }
    // Find the base again; also flip a left matra sequence.
    let firstLeftMatra = end;
    let lastLeftMatra = end;
    base = end;
    for (let k = start; k < end; k++) {
        const pos = positionOf(b, k);
        if (pos === POS_BASE_C) {
            base = k;
            break;
        }
        if (pos === POS_PRE_M) {
            if (firstLeftMatra === end)
                firstLeftMatra = k;
            lastLeftMatra = k;
        }
    }
    // https://github.com/harfbuzz/harfbuzz/issues/3863
    if (firstLeftMatra < lastLeftMatra) {
        // Clusters are merged later.
        b.reverseRange(firstLeftMatra, lastLeftMatra + 1);
        // Reverse nuktas and the like back.
        let k = firstLeftMatra;
        for (let j = k; j <= lastLeftMatra; j++) {
            if (flag(categoryOf(b, j)) & MATRA_FLAGS) {
                b.reverseRange(k, j + 1);
                k = j + 1;
            }
        }
    }
    // Merge what moved from after the base to before it; pre-base clusters are handled in final
    // reordering. Old-spec moved halants, so it merges everything after the base.
    // https://github.com/harfbuzz/harfbuzz/issues/2272
    if (indic.isOldSpec || end - start > 127) {
        b.mergeClusters(base, end);
    }
    else {
        for (let k = base; k < end; k++) {
            const order = syllableOf(b, k);
            if (order === 255)
                continue;
            let min = k;
            let max = k;
            let j = start + order;
            while (j !== k) {
                min = Math.min(min, j);
                max = Math.max(max, j);
                const next = start + syllableOf(b, j);
                setSyllable(b, j, 255);
                j = next;
            }
            b.mergeClusters(Math.max(base, min), max + 1);
        }
    }
    for (let k = start; k < end; k++)
        setSyllable(b, k, syllable);
    // Masks: reph, pre-base, post-base.
    for (let k = start; k < end && positionOf(b, k) === POS_RA_TO_BECOME_REPH; k++)
        b.mask[k] = (b.mask[k] | masks[RPHF]) >>> 0;
    let mask = masks[HALF];
    if (!indic.isOldSpec && indic.config.blwfMode === BLWF_MODE_PRE_AND_POST)
        mask |= masks[BLWF];
    for (let k = start; k < base; k++)
        b.mask[k] = (b.mask[k] | mask) >>> 0;
    mask = masks[BLWF] | masks[ABVF] | masks[PSTF];
    for (let k = base + 1; k < end; k++)
        b.mask[k] = (b.mask[k] | mask) >>> 0;
    // Old-spec eyelash Ra takes blwf below half forms too, unless Ra,H,ZWJ asks for it.
    if (indic.isOldSpec && b.script === TAG_DEVA) {
        for (let k = start; k + 1 < base; k++) {
            if (categoryOf(b, k) === OT_RA &&
                categoryOf(b, k + 1) === OT_H &&
                (k + 2 === base || categoryOf(b, k + 2) !== OT_ZWJ)) {
                b.mask[k] = (b.mask[k] | masks[BLWF]) >>> 0;
                b.mask[k + 1] = (b.mask[k + 1] | masks[BLWF]) >>> 0;
            }
        }
    }
    // Mark a Halant,Ra pair that forms pref.
    if (masks[PREF] !== 0 && base + 2 < end) {
        for (let k = base + 1; k + 1 < end; k++) {
            if (indic.pair(indic.pref, b, b.glyph[k], b.glyph[k + 1])) {
                b.mask[k] = (b.mask[k] | masks[PREF]) >>> 0;
                b.mask[k + 1] = (b.mask[k + 1] | masks[PREF]) >>> 0;
                break;
            }
        }
    }
    // A ZWNJ disables half up to the previous consonant. Both joiners block cjct by being there.
    for (let k = start + 1; k < end; k++) {
        if (!isJoiner(b, k))
            continue;
        const nonJoiner = categoryOf(b, k) === OT_ZWNJ;
        let j = k;
        do {
            j--;
            if (nonJoiner)
                b.mask[j] = (b.mask[j] & ~masks[HALF]) >>> 0;
        } while (j > start && !isConsonant(b, j));
    }
}
function finalReordering(plan, font, b) {
    if (b.len === 0)
        return false;
    const indic = plan.data;
    const virama = indic.config.virama === 0 ? 0 : font.funcs.nominalGlyph(indic.config.virama);
    let start = 0;
    let end = nextSyllable(b, 0);
    while (start < b.len) {
        finalReorderingSyllable(indic, b, virama, start, end);
        start = end;
        end = nextSyllable(b, start);
    }
    return false;
}
function finalReorderingSyllable(indic, b, virama, start, end) {
    const masks = indic.masks;
    const prefMask = masks[PREF];
    const script = b.script;
    // Ligation may have lost a halant's category; recover it for the virama glyph.
    if (virama !== 0) {
        for (let k = start; k < end; k++) {
            const v1 = b.var1[k];
            if (b.glyph[k] === virama && v1 & GPROPS_LIGATED && v1 & GPROPS_MULTIPLIED) {
                setCategory(b, k, OT_H);
                b.var1[k] = (v1 & ~(GPROPS_LIGATED | GPROPS_MULTIPLIED)) >>> 0;
            }
        }
    }
    // 4. Final reordering, after the basic features.
    let tryPref = prefMask !== 0;
    let base = start;
    while (base < end) {
        if (positionOf(b, base) >= POS_BASE_C) {
            if (tryPref && base + 1 < end) {
                for (let k = base + 1; k < end; k++) {
                    if ((b.mask[k] & prefMask) === 0)
                        continue;
                    const v1 = b.var1[k];
                    if (!(v1 & GPROPS_SUBSTITUTED && ligatedAndDidntMultiply(b, k))) {
                        // A pref candidate that formed nothing: the base is around here.
                        base = k;
                        while (base < end && isHalant(b, base))
                            base++;
                        if (base < end)
                            setPosition(b, base, POS_BASE_C);
                        tryPref = false;
                    }
                    break;
                }
                // The base was lost to trailing halants.
                if (base === end)
                    break;
            }
            // Malayalam skips unformed below (not post) forms.
            if (script === TAG_MLYM) {
                let k = base + 1;
                while (k < end) {
                    while (k < end && isJoiner(b, k))
                        k++;
                    if (k === end || !isHalant(b, k))
                        break;
                    k++;
                    while (k < end && isJoiner(b, k))
                        k++;
                    if (k < end && isConsonant(b, k) && positionOf(b, k) === POS_BELOW_C) {
                        base = k;
                        setPosition(b, k, POS_BASE_C);
                    }
                    k++;
                }
            }
            if (start < base && positionOf(b, base) > POS_BASE_C)
                base--;
            break;
        }
        base++;
    }
    if (base === end && start < base && isOneOf(b, base - 1, flag(OT_ZWJ)))
        base--;
    if (base < end) {
        while (start < base && isOneOf(b, base, flag(OT_N) | flag(OT_H)))
            base--;
    }
    // Move a pre-base matra after the last standalone halant before the base. ZWJ after the
    // halant keeps the matra left of it. https://github.com/harfbuzz/harfbuzz/issues/1070
    if (start + 1 < end && start < base) {
        // Without a base, before the last glyph.
        let newPos = base === end ? base - 2 : base - 1;
        // Malayalam and Tamil have no half forms; their 'half' glyphs are chillus.
        if (script !== TAG_MLYM && script !== TAG_TAML) {
            for (;;) {
                while (newPos > start && !isOneOf(b, newPos, MATRA_FLAGS | flag(OT_H)))
                    newPos--;
                // Only past a halant that is not part of the matra.
                if (isHalant(b, newPos) && positionOf(b, newPos) !== POS_PRE_M) {
                    if (newPos + 1 < end && categoryOf(b, newPos + 1) === OT_ZWJ && newPos > start) {
                        newPos--;
                        continue;
                    }
                }
                else {
                    newPos = start;
                }
                break;
            }
        }
        if (start < newPos && positionOf(b, newPos) !== POS_PRE_M) {
            for (let k = newPos; k > start; k--) {
                if (positionOf(b, k - 1) !== POS_PRE_M)
                    continue;
                const oldPos = k - 1;
                if (oldPos < base && base <= newPos)
                    base--;
                b.rotateLeft(oldPos, newPos + 1);
                // Merged after the move on purpose.
                b.mergeClusters(newPos, Math.min(end, base + 1));
                newPos--;
            }
        }
        else {
            for (let k = start; k < base; k++) {
                if (positionOf(b, k) === POS_PRE_M) {
                    b.mergeClusters(k, Math.min(end, base + 1));
                    break;
                }
            }
        }
    }
    // Reorder reph. A Ra,H reph moves only when it ligated; an encoded repha only when it did not.
    const repha = categoryOf(b, start) === OT_REPHA;
    if (start + 1 < end &&
        positionOf(b, start) === POS_RA_TO_BECOME_REPH &&
        repha !== ligatedAndDidntMultiply(b, start)) {
        const newRephPos = rephTarget(indic, b, start, end, base);
        b.mergeClusters(start, newRephPos + 1);
        b.rotateLeft(start, newRephPos + 1);
        if (start < base && base <= newRephPos)
            base--;
    }
    // Reorder a pre-base-reordering consonant that formed through pref.
    if (tryPref && base + 1 < end) {
        for (let k = base + 1; k < end; k++) {
            if ((b.mask[k] & prefMask) === 0)
                continue;
            if (ligatedAndDidntMultiply(b, k)) {
                // Find the target like a pre-base matra, else just before the base.
                let newPos = base;
                if (script !== TAG_MLYM && script !== TAG_TAML) {
                    while (newPos > start && !isOneOf(b, newPos - 1, MATRA_FLAGS | flag(OT_H)))
                        newPos--;
                }
                if (newPos > start && isHalant(b, newPos - 1) && newPos < end && isJoiner(b, newPos))
                    newPos++;
                b.mergeClusters(newPos, k + 1);
                b.rotateRight(newPos, k + 1);
            }
            break;
        }
    }
    // init applies to a left matra at a word start.
    if (positionOf(b, start) === POS_PRE_M) {
        const gc = start === 0 ? -1 : b.var2[start - 1] & UPROPS_GC;
        if (start === 0 || gc < GC_FORMAT || gc > GC_NON_SPACING_MARK) {
            b.mask[start] = (b.mask[start] | masks[INIT]) >>> 0;
        }
        else {
            b.unsafeToBreak(start - 1, start + 1);
        }
    }
}
// Steps 1 to 6 of reph reordering: the index the reph moves to.
function rephTarget(indic, b, start, end, base) {
    const rephPos = indic.config.rephPos;
    let pos;
    if (rephPos !== POS_AFTER_POST) {
        // 2. After the first explicit halant between the first post-reph consonant and the last
        // main consonant, and after a joiner that follows it.
        pos = afterFirstHalant(b, start, base);
        if (pos >= 0)
            return pos;
        // 3. After the main consonant.
        if (rephPos === POS_AFTER_MAIN) {
            pos = base;
            while (pos + 1 < end && positionOf(b, pos + 1) <= POS_AFTER_MAIN)
                pos++;
            if (pos < end)
                return pos;
        }
        // 4. Before the first post-base consonant.
        if (rephPos === POS_AFTER_SUB) {
            pos = base;
            const stop = (1 << POS_POST_C) | (1 << POS_AFTER_POST) | (1 << POS_SMVD);
            while (pos + 1 < end && ((1 << positionOf(b, pos + 1)) & stop) === 0)
                pos++;
            if (pos < end)
                return pos;
        }
    }
    // 5. Copied from step 2. https://github.com/harfbuzz/harfbuzz/issues/2298
    pos = afterFirstHalant(b, start, base);
    if (pos >= 0)
        return pos;
    // 6. The end of the syllable, before vedic signs.
    pos = end - 1;
    while (pos > start && positionOf(b, pos) === POS_SMVD)
        pos--;
    // After a Matra,Halant the reph goes before the halant to interact with the matra.
    if (isHalant(b, pos)) {
        const stop = pos;
        for (let k = base + 1; k < stop; k++)
            if (flag(categoryOf(b, k)) & MATRA_FLAGS)
                pos--;
    }
    return pos;
}
function afterFirstHalant(b, start, base) {
    let pos = start + 1;
    while (pos < base && !isHalant(b, pos))
        pos++;
    if (pos < base && isHalant(b, pos)) {
        if (pos + 1 < base && isJoiner(b, pos + 1))
            pos++;
        return pos;
    }
    return -1;
}
export const INDIC_SHAPER = {
    collectFeatures,
    overrideFeatures,
    createData: (plan, font) => new IndicPlan(plan, font),
    preprocessText: preprocessVowelConstraints,
    normalizationPreference: NORMALIZATION_COMPOSED_DIACRITICS_NO_SHORT_CIRCUIT,
    decompose,
    compose,
    setupMasks,
    gposTag: 0,
    zeroWidthMarks: ZERO_WIDTH_MARKS_NONE,
    fallbackPosition: false,
};
