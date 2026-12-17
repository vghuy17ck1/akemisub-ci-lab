// Khmer shaper. Ported from HarfRust harfrust/src/ot/shaper/khmer.rs (e55117d), after HarfBuzz
// hb-ot-shaper-khmer.cc.
import { tag } from '../../tag.js';
import { compose as composeUnicode, decompose as decomposeUnicode, generalCategory, isMarkCategory, } from '../../unicode/unicode.js';
import { findSyllablesKhmer, KHMER_BROKEN_CLUSTER } from '../machines/khmer-machine.js';
import { F_GLOBAL, F_GLOBAL_MANUAL_JOINERS, F_MANUAL_JOINERS, F_NONE, F_PER_SYLLABLE, } from '../map.js';
import { OT_DOTTEDCIRCLE, OT_H, OT_RA, OT_REPHA } from './indic.js';
import { indicCategories } from './indic-table.js';
import { NORMALIZATION_COMPOSED_DIACRITICS_NO_SHORT_CIRCUIT, ZERO_WIDTH_MARKS_NONE, } from './shaper.js';
import { categoryOf, clearSyllables, insertDottedCircles, limitSyllableLength, nextSyllable, SyllableRun, setCategory, syllableOf, unsafeToBreakSyllables, } from './syllabic.js';
const OT_VPRE = 22;
// The first five apply per syllable before the syllables are cleared.
const FEATURES = [
    [tag('pref'), F_MANUAL_JOINERS | F_PER_SYLLABLE],
    [tag('blwf'), F_MANUAL_JOINERS | F_PER_SYLLABLE],
    [tag('abvf'), F_MANUAL_JOINERS | F_PER_SYLLABLE],
    [tag('pstf'), F_MANUAL_JOINERS | F_PER_SYLLABLE],
    [tag('cfar'), F_MANUAL_JOINERS | F_PER_SYLLABLE],
    [tag('pres'), F_GLOBAL_MANUAL_JOINERS],
    [tag('abvs'), F_GLOBAL_MANUAL_JOINERS],
    [tag('blws'), F_GLOBAL_MANUAL_JOINERS],
    [tag('psts'), F_GLOBAL_MANUAL_JOINERS],
];
const BASIC_FEATURES = 5;
const PREF = 0;
const BLWF = 1;
const ABVF = 2;
const PSTF = 3;
const CFAR = 4;
class KhmerPlan {
    masks = new Uint32Array(FEATURES.length);
    run = new SyllableRun();
    constructor(plan) {
        for (let i = 0; i < FEATURES.length; i++) {
            const [featureTag, flags] = FEATURES[i];
            this.masks[i] = flags & F_GLOBAL ? 0 : plan.map.oneMask(featureTag);
        }
    }
}
function collectFeatures(planner) {
    const map = planner.map;
    map.addGsubPause(setupSyllables);
    map.addGsubPause(reorderKhmer);
    // Uniscribe does not pause between the basic features.
    // https://github.com/harfbuzz/harfbuzz/issues/974
    map.enableFeature(tag('locl'), F_PER_SYLLABLE, 1);
    map.enableFeature(tag('ccmp'), F_PER_SYLLABLE, 1);
    for (let i = 0; i < BASIC_FEATURES; i++) {
        const [featureTag, flags] = FEATURES[i];
        map.addFeature(featureTag, flags, 1);
    }
    // https://github.com/harfbuzz/harfbuzz/issues/3531
    map.addGsubPause(clearSyllables);
    for (let i = BASIC_FEATURES; i < FEATURES.length; i++) {
        const [featureTag, flags] = FEATURES[i];
        map.addFeature(featureTag, flags, 1);
    }
}
function overrideFeatures(planner) {
    // The Khmer spec lists clig among the required features.
    planner.map.enableFeature(tag('clig'), F_NONE, 1);
    planner.map.disableFeature(tag('liga'));
}
function decompose(_plan, _font, ab, out) {
    // Split matras without Unicode decompositions.
    switch (ab) {
        case 0x17be:
        case 0x17bf:
        case 0x17c0:
        case 0x17c4:
        case 0x17c5:
            out[0] = 0x17c1;
            out[1] = ab;
            return true;
        default:
            return decomposeUnicode(ab, out);
    }
}
function compose(_plan, _font, a, b) {
    // Keeps split matras apart.
    if (isMarkCategory(generalCategory(a)))
        return 0;
    return composeUnicode(a, b);
}
function setupMasks(_plan, _font, b) {
    for (let i = 0; i < b.len; i++)
        setCategory(b, i, indicCategories(b.glyph[i]) & 0xff);
}
function setupSyllables(plan, _font, b) {
    const run = plan.data.run;
    run.load(b);
    const broken = findSyllablesKhmer(run.categories, b.len, run.syllables, run.machine);
    run.store(b, broken);
    limitSyllableLength(b);
    unsafeToBreakSyllables(b);
    return false;
}
function reorderKhmer(plan, font, b) {
    const khmer = plan.data;
    const inserted = insertDottedCircles(font, b, KHMER_BROKEN_CLUSTER, OT_DOTTEDCIRCLE, OT_REPHA, -1);
    let start = 0;
    let end = nextSyllable(b, 0);
    while (start < b.len) {
        // Consonant syllables and broken clusters.
        if ((syllableOf(b, start) & 0x0f) <= KHMER_BROKEN_CLUSTER)
            reorderConsonantSyllable(khmer, b, start, end);
        start = end;
        end = nextSyllable(b, start);
    }
    return inserted;
}
function reorderConsonantSyllable(khmer, b, start, end) {
    const masks = khmer.masks;
    const post = masks[BLWF] | masks[ABVF] | masks[PSTF];
    for (let i = start + 1; i < end; i++)
        b.mask[i] = (b.mask[i] | post) >>> 0;
    let numCoengs = 0;
    for (let i = start + 1; i < end; i++) {
        const category = categoryOf(b, i);
        // Up to two Coeng: Coeng,Ro moves before the base and takes pref (subscript type 2).
        if (category === OT_H && numCoengs <= 2 && i + 1 < end) {
            numCoengs++;
            if (categoryOf(b, i + 1) === OT_RA) {
                const pref = masks[PREF];
                b.mask[i] = (b.mask[i] | pref) >>> 0;
                b.mask[i + 1] = (b.mask[i + 1] | pref) >>> 0;
                b.mergeClusters(start, i + 2);
                b.rotateRight(start, i + 2);
                b.rotateRight(start, i + 2);
                // cfar marks what follows, so MS Khmer fonts tell Coeng,Ro,Coeng,Ka from
                // Coeng,Ka,Coeng,Ro.
                const cfar = masks[CFAR];
                if (cfar !== 0)
                    for (let k = i + 2; k < end; k++)
                        b.mask[k] = (b.mask[k] | cfar) >>> 0;
                numCoengs = 2;
            }
        }
        else if (category === OT_VPRE) {
            // A left matra piece moves to the start.
            b.mergeClusters(start, i + 1);
            b.rotateRight(start, i + 1);
        }
    }
}
export const KHMER_SHAPER = {
    collectFeatures,
    overrideFeatures,
    createData: (plan) => new KhmerPlan(plan),
    normalizationPreference: NORMALIZATION_COMPOSED_DIACRITICS_NO_SHORT_CIRCUIT,
    decompose,
    compose,
    setupMasks,
    gposTag: 0,
    zeroWidthMarks: ZERO_WIDTH_MARKS_NONE,
    fallbackPosition: false,
};
