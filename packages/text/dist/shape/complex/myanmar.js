// Myanmar shaper. Ported from HarfRust harfrust/src/ot/shaper/myanmar.rs (e55117d), after HarfBuzz
// hb-ot-shaper-myanmar.cc. Rules from https://docs.microsoft.com/en-us/typography/script-development/myanmar
import { tag } from '../../tag.js';
import { findSyllablesMyanmar } from '../machines/myanmar-machine.js';
import { F_MANUAL_ZWJ, F_PER_SYLLABLE } from '../map.js';
import { isConsonant, OT_A, OT_DOTTEDCIRCLE, OT_H, OT_RA } from './indic.js';
import { indicCategories } from './indic-table.js';
import { NORMALIZATION_COMPOSED_DIACRITICS_NO_SHORT_CIRCUIT, NORMALIZATION_NONE, ZERO_WIDTH_MARKS_BY_GDEF_EARLY, ZERO_WIDTH_MARKS_NONE, } from './shaper.js';
import { categoryOf, clearSyllables, insertDottedCircles, limitSyllableLength, nextSyllable, positionOf, SyllableRun, setCategory, setPosition, syllableOf, unsafeToBreakSyllables, } from './syllabic.js';
// Categories only Myanmar uses.
const OT_VBLW = 21;
const OT_VPRE = 22;
const OT_AS = 32; // Asat
const OT_MR = 36; // Medial ra
const OT_VS = 40; // Variation selector
// Positions.
const POS_PRE_M = 2;
const POS_PRE_C = 3;
const POS_BASE_C = 4;
const POS_AFTER_MAIN = 5;
const POS_BEFORE_SUB = 7;
const POS_BELOW_C = 8;
const POS_AFTER_SUB = 9;
// Syllable types.
const CONSONANT_SYLLABLE = 0;
const BROKEN_CLUSTER = 2;
// Basic features apply one at a time after reordering, the rest all at once after clearing syllables.
const BASIC_FEATURES = [tag('rphf'), tag('pref'), tag('blwf'), tag('pstf')];
const OTHER_FEATURES = [tag('pres'), tag('abvs'), tag('blws'), tag('psts')];
function collectFeatures(planner) {
    const map = planner.map;
    // Before any lookup applies.
    map.addGsubPause(setupSyllables);
    map.enableFeature(tag('locl'), F_PER_SYLLABLE, 1);
    // The Indic specs do not require ccmp, but its uses come first.
    map.enableFeature(tag('ccmp'), F_PER_SYLLABLE, 1);
    map.addGsubPause(reorderMyanmar);
    for (const feature of BASIC_FEATURES) {
        map.enableFeature(feature, F_MANUAL_ZWJ | F_PER_SYLLABLE, 1);
        map.addGsubPause();
    }
    map.addGsubPause(clearSyllables);
    for (const feature of OTHER_FEATURES)
        map.enableFeature(feature, F_MANUAL_ZWJ, 1);
}
// Only the category is kept here; positions are set during reordering.
function setupMasks(_plan, _font, b) {
    for (let i = 0; i < b.len; i++) {
        setCategory(b, i, indicCategories(b.glyph[i]) & 0xff);
        setPosition(b, i, 0);
    }
}
function setupSyllables(plan, _font, b) {
    const run = plan.data;
    run.load(b);
    const broken = findSyllablesMyanmar(run.categories, b.len, run.syllables);
    run.store(b, broken);
    limitSyllableLength(b);
    unsafeToBreakSyllables(b);
    return false;
}
function reorderMyanmar(_plan, font, b) {
    const inserted = insertDottedCircles(font, b, BROKEN_CLUSTER, OT_DOTTEDCIRCLE, -1, -1);
    let start = 0;
    let end = nextSyllable(b, 0);
    while (start < b.len) {
        // Dotted circles are already in, so a broken cluster reorders like a consonant syllable.
        const kind = syllableOf(b, start) & 0x0f;
        if (kind === CONSONANT_SYLLABLE || kind === BROKEN_CLUSTER) {
            initialReorderingConsonantSyllable(b, start, end);
        }
        start = end;
        end = nextSyllable(b, start);
    }
    return inserted;
}
function initialReorderingConsonantSyllable(b, start, end) {
    let base = end;
    let hasReph = false;
    let limit = start;
    if (start + 3 <= end &&
        categoryOf(b, start) === OT_RA &&
        categoryOf(b, start + 1) === OT_AS &&
        categoryOf(b, start + 2) === OT_H) {
        limit += 3;
        base = start;
        hasReph = true;
    }
    if (!hasReph)
        base = limit;
    for (let i = limit; i < end; i++) {
        if (isConsonant(b, i)) {
            base = i;
            break;
        }
    }
    let i = start;
    const rephEnd = start + (hasReph ? 3 : 0);
    while (i < rephEnd)
        setPosition(b, i++, POS_AFTER_MAIN);
    while (i < base)
        setPosition(b, i++, POS_PRE_C);
    if (i < end)
        setPosition(b, i++, POS_BASE_C);
    let pos = POS_AFTER_MAIN;
    // The whole of Myanmar reordering.
    for (; i < end; i++) {
        const cat = categoryOf(b, i);
        if (cat === OT_MR) {
            // Pre-base reordering
            setPosition(b, i, POS_PRE_C);
        }
        else if (cat === OT_VPRE) {
            // Left matra
            setPosition(b, i, POS_PRE_M);
        }
        else if (cat === OT_VS) {
            setPosition(b, i, positionOf(b, i - 1));
        }
        else if (pos === POS_AFTER_MAIN && cat === OT_VBLW) {
            pos = POS_BELOW_C;
            setPosition(b, i, pos);
        }
        else if (pos === POS_BELOW_C && cat === OT_A) {
            setPosition(b, i, POS_BEFORE_SUB);
        }
        else if (pos === POS_BELOW_C && cat === OT_VBLW) {
            setPosition(b, i, pos);
        }
        else if (pos === POS_BELOW_C) {
            pos = POS_AFTER_SUB;
            setPosition(b, i, pos);
        }
        else {
            setPosition(b, i, pos);
        }
    }
    // Stable insertion sort by position.
    for (let k = start + 1; k < end; k++) {
        const p = positionOf(b, k);
        let j = k;
        while (j > start && positionOf(b, j - 1) > p)
            j--;
        if (j < k) {
            b.mergeClusters(j, k + 1);
            b.rotateRight(j, k + 1);
        }
    }
    // Flip the left matra sequence.
    let firstLeftMatra = end;
    let lastLeftMatra = end;
    for (let k = start; k < end; k++) {
        if (positionOf(b, k) === POS_PRE_M) {
            if (firstLeftMatra === end)
                firstLeftMatra = k;
            lastLeftMatra = k;
        }
    }
    // https://github.com/harfbuzz/harfbuzz/issues/3863
    if (firstLeftMatra < lastLeftMatra) {
        // The clusters are merged already.
        b.reverseRange(firstLeftMatra, lastLeftMatra + 1);
        // Reverse back the variation selectors and the like.
        let from = firstLeftMatra;
        for (let j = from; j <= lastLeftMatra; j++) {
            if (categoryOf(b, j) === OT_VPRE) {
                b.reverseRange(from, j + 1);
                from = j + 1;
            }
        }
    }
}
export const MYANMAR_SHAPER = {
    collectFeatures,
    createData: () => new SyllableRun(),
    normalizationPreference: NORMALIZATION_COMPOSED_DIACRITICS_NO_SHORT_CIRCUIT,
    setupMasks,
    gposTag: 0,
    zeroWidthMarks: ZERO_WIDTH_MARKS_BY_GDEF_EARLY,
    fallbackPosition: false,
};
// Zawgyi encoding: all automatic processing is off.
// https://github.com/harfbuzz/harfbuzz/issues/1162
export const MYANMAR_ZAWGYI_SHAPER = {
    normalizationPreference: NORMALIZATION_NONE,
    gposTag: 0,
    zeroWidthMarks: ZERO_WIDTH_MARKS_NONE,
    fallbackPosition: false,
};
