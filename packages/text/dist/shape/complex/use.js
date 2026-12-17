// Universal Shaping Engine. Ported from HarfRust harfrust/src/ot/shaper/use_.rs (e55117d), after
// HarfBuzz hb-ot-shaper-use.cc.
import { tag } from '../../tag.js';
import { compose as composeUnicode, generalCategory, isMarkCategory, } from '../../unicode/unicode.js';
import { GPROPS_LIGATED, GPROPS_SUBSTITUTED, isUnicodeMark, ligComp, } from '../buffer.js';
import { findSyllablesUse, USE_BROKEN_CLUSTER, USE_HIEROGLYPH_CLUSTER, USE_NON_CLUSTER, USE_SAKOT_TERMINATED_CLUSTER, USE_STANDARD_CLUSTER, USE_SYMBOL_CLUSTER, USE_VIRAMA_TERMINATED_CLUSTER, } from '../machines/use-machine.js';
import { F_MANUAL_ZWJ, F_NONE, F_PER_SYLLABLE } from '../map.js';
import { ArabicPlan, setupArabicMasks } from './arabic.js';
import { NORMALIZATION_COMPOSED_DIACRITICS_NO_SHORT_CIRCUIT, ZERO_WIDTH_MARKS_BY_GDEF_EARLY, } from './shaper.js';
import { categoryOf, clearSyllables, insertDottedCircles, limitSyllableLength, nextSyllable, SyllableRun, setCategory, syllableOf, unsafeToBreakSyllables, } from './syllabic.js';
import { useCategory } from './use-table.js';
import { preprocessVowelConstraints } from './vowel-constraints.js';
// Categories used here.
const B = 1;
const H = 12;
const R = 18;
const VPRE = 22;
const VMPRE = 23;
const IS = 44;
const HVM = 53;
// Post-base categories: FAbv, FBlw, FPst, MAbv, MBlw, MPst, MPre, VPre, VMPre below 32, and
// VAbv, VBlw, VPst, VMAbv, VMBlw, VMPst, FMAbv, FMBlw, FMPst from 32.
const POST_BASE_LOW = (1 << 22) |
    (1 << 23) |
    (1 << 24) |
    (1 << 25) |
    (1 << 26) |
    (1 << 27) |
    (1 << 28) |
    (1 << 29) |
    (1 << 30);
const POST_BASE_HIGH = (1 << (33 - 32)) |
    (1 << (34 - 32)) |
    (1 << (35 - 32)) |
    (1 << (37 - 32)) |
    (1 << (38 - 32)) |
    (1 << (39 - 32)) |
    (1 << (45 - 32)) |
    (1 << (46 - 32)) |
    (1 << (47 - 32));
const BASIC_FEATURES = [
    tag('rkrf'),
    tag('abvf'),
    tag('blwf'),
    tag('half'),
    tag('pstf'),
    tag('vatu'),
    tag('cjct'),
];
// Isolated, initial, medial and terminal, in that order.
const TOPOGRAPHICAL_FEATURES = [tag('isol'), tag('init'), tag('medi'), tag('fina')];
const OTHER_FEATURES = [tag('abvs'), tag('blws'), tag('haln'), tag('pres'), tag('psts')];
const FORM_ISOLATED = 0;
const FORM_INITIAL = 1;
const FORM_MEDIAL = 2;
const FORM_TERMINAL = 3;
// Scripts that join like Arabic.
const ARABIC_JOINING = [
    tag('Adlm'),
    tag('Arab'),
    tag('Chrs'),
    tag('Rohg'),
    tag('Mand'),
    tag('Mani'),
    tag('Mong'),
    tag('Nkoo'),
    tag('Ougr'),
    tag('Phag'),
    tag('Phlp'),
    tag('Sogd'),
    tag('Syrc'),
];
class UsePlan {
    rphfMask;
    arabic;
    topographicalMasks = new Uint32Array(4);
    run = new SyllableRun();
    isMark = new Uint8Array(0);
    constructor(plan) {
        const map = plan.map;
        this.rphfMask = map.oneMask(tag('rphf'));
        this.arabic = ARABIC_JOINING.includes(plan.script) ? new ArabicPlan(plan) : null;
        for (let i = 0; i < 4; i++) {
            const mask = map.oneMask(TOPOGRAPHICAL_FEATURES[i]);
            this.topographicalMasks[i] = mask === map.globalMask ? 0 : mask;
        }
    }
}
function isPostBase(category) {
    if (category < 32)
        return ((1 << category) & POST_BASE_LOW) !== 0;
    return category < 64 && ((1 << (category - 32)) & POST_BASE_HIGH) !== 0;
}
function isHalantUse(b, i) {
    const category = categoryOf(b, i);
    return ((category === H || category === HVM || category === IS) &&
        (b.var1[i] & GPROPS_LIGATED) === 0);
}
function collectFeatures(planner) {
    const map = planner.map;
    map.addGsubPause(setupSyllables);
    // Default glyph pre-processing group.
    map.enableFeature(tag('locl'), F_PER_SYLLABLE, 1);
    map.enableFeature(tag('ccmp'), F_PER_SYLLABLE, 1);
    map.enableFeature(tag('nukt'), F_PER_SYLLABLE, 1);
    map.enableFeature(tag('akhn'), F_MANUAL_ZWJ | F_PER_SYLLABLE, 1);
    // Reordering group.
    map.addGsubPause(clearSubstitutionFlags);
    map.addFeature(tag('rphf'), F_MANUAL_ZWJ | F_PER_SYLLABLE, 1);
    map.addGsubPause(recordRphf);
    map.addGsubPause(clearSubstitutionFlags);
    map.enableFeature(tag('pref'), F_MANUAL_ZWJ | F_PER_SYLLABLE, 1);
    map.addGsubPause(recordPref);
    // Orthographic unit shaping group.
    for (const featureTag of BASIC_FEATURES)
        map.enableFeature(featureTag, F_MANUAL_ZWJ | F_PER_SYLLABLE, 1);
    map.addGsubPause(reorderUse);
    map.addGsubPause(clearSyllables);
    // Topographical features.
    for (const featureTag of TOPOGRAPHICAL_FEATURES)
        map.addFeature(featureTag, F_NONE, 1);
    map.addGsubPause();
    // Standard typographic presentation.
    for (const featureTag of OTHER_FEATURES)
        map.enableFeature(featureTag, F_MANUAL_ZWJ, 1);
}
function compose(_plan, _font, a, b) {
    // Keeps split matras apart.
    if (isMarkCategory(generalCategory(a)))
        return 0;
    return composeUnicode(a, b);
}
function setupMasks(plan, _font, b) {
    const data = plan.data;
    if (data.arabic)
        setupArabicMasks(data.arabic, plan.script, b);
    for (let i = 0; i < b.len; i++)
        setCategory(b, i, useCategory(b.glyph[i]));
}
function setupSyllables(plan, _font, b) {
    const data = plan.data;
    const run = data.run;
    run.load(b);
    if (data.isMark.length < b.len)
        data.isMark = new Uint8Array(run.categories.length);
    for (let i = 0; i < b.len; i++)
        data.isMark[i] = isUnicodeMark(b.var2[i]) ? 1 : 0;
    const broken = findSyllablesUse(run.categories, data.isMark, b.len, run.syllables, run.machine);
    run.store(b, broken);
    limitSyllableLength(b);
    unsafeToBreakSyllables(b);
    setupRphfMask(data, b);
    setupTopographicalMasks(data, b);
    return false;
}
// Repha, or the first three glyphs of each syllable, may form rphf.
function setupRphfMask(data, b) {
    const mask = data.rphfMask;
    if (mask === 0)
        return;
    let start = 0;
    let end = nextSyllable(b, 0);
    while (start < b.len) {
        const limit = categoryOf(b, start) === R ? 1 : Math.min(3, end - start);
        for (let i = start; i < start + limit; i++)
            b.mask[i] = (b.mask[i] | mask) >>> 0;
        start = end;
        end = nextSyllable(b, start);
    }
}
// Joining forms per cluster, for scripts that do not join like Arabic.
function setupTopographicalMasks(data, b) {
    if (data.arabic)
        return;
    const masks = data.topographicalMasks;
    const allMasks = masks[0] | masks[1] | masks[2] | masks[3];
    if (allMasks === 0)
        return;
    const otherMasks = ~allMasks;
    let lastStart = 0;
    let lastForm = -1;
    let start = 0;
    let end = nextSyllable(b, 0);
    while (start < b.len) {
        const kind = syllableOf(b, start) & 0x0f;
        if (kind === USE_HIEROGLYPH_CLUSTER || kind === USE_NON_CLUSTER) {
            lastForm = -1;
        }
        else {
            const join = lastForm === FORM_TERMINAL || lastForm === FORM_ISOLATED;
            if (join) {
                const form = masks[lastForm === FORM_TERMINAL ? FORM_MEDIAL : FORM_INITIAL];
                for (let i = lastStart; i < start; i++)
                    b.mask[i] = ((b.mask[i] & otherMasks) | form) >>> 0;
            }
            lastForm = join ? FORM_TERMINAL : FORM_ISOLATED;
            const form = masks[lastForm];
            for (let i = start; i < end; i++)
                b.mask[i] = ((b.mask[i] & otherMasks) | form) >>> 0;
        }
        lastStart = start;
        start = end;
        end = nextSyllable(b, start);
    }
}
function clearSubstitutionFlags(_plan, _font, b) {
    for (let i = 0; i < b.len; i++)
        b.var1[i] = (b.var1[i] & ~GPROPS_SUBSTITUTED) >>> 0;
    return false;
}
// A glyph that rphf substituted becomes a repha.
function recordRphf(plan, _font, b) {
    const mask = plan.data.rphfMask;
    if (mask === 0)
        return false;
    let start = 0;
    let end = nextSyllable(b, 0);
    while (start < b.len) {
        for (let i = start; i < end; i++) {
            if ((b.mask[i] & mask) === 0)
                break;
            if (b.var1[i] & GPROPS_SUBSTITUTED) {
                setCategory(b, i, R);
                break;
            }
        }
        start = end;
        end = nextSyllable(b, start);
    }
    return false;
}
// A glyph that pref substituted becomes a pre-base vowel.
function recordPref(_plan, _font, b) {
    let start = 0;
    let end = nextSyllable(b, 0);
    while (start < b.len) {
        for (let i = start; i < end; i++) {
            if (b.var1[i] & GPROPS_SUBSTITUTED) {
                setCategory(b, i, VPRE);
                break;
            }
        }
        start = end;
        end = nextSyllable(b, start);
    }
    return false;
}
function reorderUse(_plan, font, b) {
    const inserted = insertDottedCircles(font, b, USE_BROKEN_CLUSTER, B, R, -1);
    let start = 0;
    let end = nextSyllable(b, 0);
    while (start < b.len) {
        reorderSyllable(b, start, end);
        start = end;
        end = nextSyllable(b, start);
    }
    return inserted;
}
function reorderSyllable(b, start, end) {
    const kind = syllableOf(b, start) & 0x0f;
    if (kind !== USE_VIRAMA_TERMINATED_CLUSTER &&
        kind !== USE_SAKOT_TERMINATED_CLUSTER &&
        kind !== USE_STANDARD_CLUSTER &&
        kind !== USE_SYMBOL_CLUSTER &&
        kind !== USE_BROKEN_CLUSTER)
        return;
    // A repha moves before the first post-base glyph, or to the end.
    if (categoryOf(b, start) === R && end - start > 1) {
        for (let i = start + 1; i < end; i++) {
            const postBase = isPostBase(categoryOf(b, i)) || isHalantUse(b, i);
            if (postBase || i === end - 1) {
                const last = postBase ? i - 1 : i;
                b.mergeClusters(start, last + 1);
                b.rotateLeft(start, last + 1);
                break;
            }
        }
    }
    // Pre-base vowels move to just after the last halant.
    let j = start;
    for (let i = start; i < end; i++) {
        const category = categoryOf(b, i);
        if (isHalantUse(b, i)) {
            j = i + 1;
        }
        else if ((category === VPRE || category === VMPRE) &&
            ligComp(b.var1[i]) === 0 &&
            j < i) {
            b.mergeClusters(j, i + 1);
            b.rotateRight(j, i + 1);
        }
    }
}
export const USE_SHAPER = {
    collectFeatures,
    createData: (plan) => new UsePlan(plan),
    preprocessText: preprocessVowelConstraints,
    normalizationPreference: NORMALIZATION_COMPOSED_DIACRITICS_NO_SHORT_CIRCUIT,
    compose,
    setupMasks,
    gposTag: 0,
    zeroWidthMarks: ZERO_WIDTH_MARKS_BY_GDEF_EARLY,
    fallbackPosition: false,
};
