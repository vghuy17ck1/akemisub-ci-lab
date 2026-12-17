// Shape plan: the features and decisions for one script, direction and feature list. Ported
// from HarfRust harfrust/src/planner.rs and plan.rs (e55117d), after HarfBuzz hb-ot-shape.cc.
import { tag } from '../tag.js';
import { aat } from './aat/registry.js';
import { DIRECTION_LTR, DIRECTION_RTL, isHorizontal } from './buffer.js';
import { complexShaper } from './complex/index.js';
import { DEFAULT_SHAPER, DUMBER_SHAPER, ZERO_WIDTH_MARKS_NONE, } from './complex/shaper.js';
import { normalizeLanguage, otTags } from './language.js';
import { F_GLOBAL, F_GLOBAL_HAS_FALLBACK, F_GLOBAL_MANUAL_JOINERS, F_GLOBAL_SEARCH, F_HAS_FALLBACK, F_NONE, F_RANDOM, GPOS, GSUB, MAX_FEATURE_VALUE, OtMapBuilder, } from './map.js';
import { shaperKind } from './script.js';
export const FEATURE_GLOBAL_END = 0xffffffff;
export function isGlobalFeature(f) {
    return f.start === 0 && f.end === FEATURE_GLOBAL_END;
}
const COMMON_FEATURES = [
    [tag('abvm'), F_GLOBAL],
    [tag('blwm'), F_GLOBAL],
    [tag('ccmp'), F_GLOBAL],
    [tag('locl'), F_GLOBAL],
    [tag('mark'), F_GLOBAL_MANUAL_JOINERS],
    [tag('mkmk'), F_GLOBAL_MANUAL_JOINERS],
    [tag('rlig'), F_GLOBAL],
];
const HORIZONTAL_FEATURES = [
    [tag('calt'), F_GLOBAL],
    [tag('clig'), F_GLOBAL],
    [tag('curs'), F_GLOBAL],
    [tag('dist'), F_GLOBAL],
    [tag('kern'), F_GLOBAL_HAS_FALLBACK],
    [tag('liga'), F_GLOBAL],
    [tag('rclt'), F_GLOBAL],
];
const TAG_RVRN = tag('rvrn');
const TAG_LTRA = tag('ltra');
const TAG_LTRM = tag('ltrm');
const TAG_RTLA = tag('rtla');
const TAG_RTLM = tag('rtlm');
const TAG_FRAC = tag('frac');
const TAG_NUMR = tag('numr');
const TAG_DNOM = tag('dnom');
const TAG_RAND = tag('rand');
const TAG_TRAK = tag('trak');
const TAG_HARF_REQUIRED = tag('Harf');
const TAG_HARF = tag('HARF');
const TAG_BUZZ_REQUIRED = tag('Buzz');
const TAG_BUZZ = tag('BUZZ');
const TAG_VERT = tag('vert');
const TAG_KERN = tag('kern');
const TAG_VKRN = tag('vkrn');
const TAG_MARK = tag('mark');
/** The shaper kind a plan for this request uses. */
export function planShaperKind(font, direction, script, language) {
    const tags = otTags(script, normalizeLanguage(language));
    const builder = new OtMapBuilder(font.gsub, font.gpos, tags.scripts, tags.languages);
    return shaperKind(script, isHorizontal(direction), builder.chosenScript[GSUB]);
}
export class ShapePlan {
    direction;
    script;
    language;
    features;
    map;
    /** The shaper HarfBuzz would use. Kinds without a port shape with the default shaper. */
    shaper;
    complex;
    /** What `complex.createData` returned. */
    data;
    fracMask;
    numrMask;
    dnomMask;
    rtlmMask;
    kernMask;
    requestedKerning;
    hasFrac;
    hasVert;
    hasGposMark;
    zeroMarks;
    fallbackGlyphClasses;
    fallbackMarkPositioning;
    adjustMarkPositioningWhenZeroing;
    applyGpos;
    /** True when AAT morx substitutes instead of GSUB. */
    applyMorx;
    /** Chain flags for morx without user features. */
    aatMap;
    applyKerx;
    applyKern;
    applyTrak;
    constructor(font, direction, script, language, features) {
        this.direction = direction;
        this.script = script;
        this.language = language;
        this.features = features.slice();
        const tags = otTags(script, normalizeLanguage(language));
        const builder = new OtMapBuilder(font.gsub, font.gpos, tags.scripts, tags.languages);
        const horizontal = isHorizontal(direction);
        builder.isSimple = true;
        builder.enableFeature(TAG_RVRN, F_NONE, 1);
        builder.addGsubPause();
        if (direction === DIRECTION_LTR) {
            builder.enableFeature(TAG_LTRA, F_NONE, 1);
            builder.enableFeature(TAG_LTRM, F_NONE, 1);
        }
        else if (direction === DIRECTION_RTL) {
            builder.enableFeature(TAG_RTLA, F_NONE, 1);
            builder.addFeature(TAG_RTLM, F_NONE, 1);
        }
        // Automatic fractions.
        builder.addFeature(TAG_FRAC, F_NONE, 1);
        builder.addFeature(TAG_NUMR, F_NONE, 1);
        builder.addFeature(TAG_DNOM, F_NONE, 1);
        builder.enableFeature(TAG_RAND, F_RANDOM, MAX_FEATURE_VALUE);
        builder.enableFeature(TAG_TRAK, F_HAS_FALLBACK, 1);
        builder.enableFeature(TAG_HARF_REQUIRED, F_NONE, 1);
        builder.enableFeature(TAG_HARF, F_NONE, 1);
        this.shaper = shaperKind(script, horizontal, builder.chosenScript[GSUB]);
        let complex = complexShaper(this.shaper);
        const scriptZeroMarks = complex.zeroWidthMarks !== ZERO_WIDTH_MARKS_NONE;
        const scriptFallbackPosition = complex.fallbackPosition;
        // morx shaping does not mix with the script shapers (harfbuzz#2124, harfbuzz#1528).
        this.applyMorx = font.morx !== undefined && (horizontal || font.gsub === undefined);
        if (this.applyMorx && complex !== DEFAULT_SHAPER)
            complex = DUMBER_SHAPER;
        this.complex = complex;
        const planner = { map: builder, direction, script };
        if (complex.collectFeatures) {
            builder.isSimple = false;
            complex.collectFeatures(planner);
        }
        builder.enableFeature(TAG_BUZZ_REQUIRED, F_NONE, 1);
        builder.enableFeature(TAG_BUZZ, F_NONE, 1);
        for (const [t, flags] of COMMON_FEATURES)
            builder.addFeature(t, flags, 1);
        if (horizontal) {
            for (const [t, flags] of HORIZONTAL_FEATURES)
                builder.addFeature(t, flags, 1);
        }
        else {
            // Fonts often list 'vert' only under some scripts, so it is searched for globally.
            builder.enableFeature(TAG_VERT, F_GLOBAL_SEARCH, 1);
        }
        if (features.length > 0)
            builder.isSimple = false;
        for (const f of features)
            builder.addFeature(f.tag, isGlobalFeature(f) ? F_GLOBAL : F_NONE, f.value);
        complex.overrideFeatures?.(planner);
        const map = builder.compile();
        this.map = map;
        this.fracMask = map.oneMask(TAG_FRAC);
        this.numrMask = map.oneMask(TAG_NUMR);
        this.dnomMask = map.oneMask(TAG_DNOM);
        this.hasFrac = this.fracMask !== 0 || (this.numrMask !== 0 && this.dnomMask !== 0);
        this.rtlmMask = map.oneMask(TAG_RTLM);
        this.hasVert = map.oneMask(TAG_VERT) !== 0;
        const kernTag = horizontal ? TAG_KERN : TAG_VKRN;
        this.kernMask = map.mask(kernTag);
        this.requestedKerning = this.kernMask !== 0;
        const hasGposKern = map.featureIndex(GPOS, kernTag) >= 0;
        this.fallbackGlyphClasses = !font.gdef || font.gdef.glyphClassDef === 0;
        const disableGpos = complex.gposTag !== 0 && complex.gposTag !== map.chosenScript[GPOS];
        const kern = font.kern;
        // Positioning by GPOS, kerx or kern; GPOS wins over kerx when GSUB is present (harfbuzz#3008).
        const hasKerx = font.face.hasTable('kerx');
        const hasGsub = !this.applyMorx && font.gsub !== undefined;
        const hasGpos = !disableGpos && font.gpos !== undefined;
        let applyKerx = hasKerx && !(hasGsub && hasGpos);
        this.applyGpos = !applyKerx && hasGpos;
        let applyKern = false;
        if (!applyKerx && (!hasGposKern || !this.applyGpos)) {
            if (hasKerx)
                applyKerx = true;
            else if (kern.length > 0)
                applyKern = scriptFallbackPosition;
        }
        this.applyKerx = applyKerx;
        this.applyKern = applyKern;
        // HarfRust applies trak to fonts that have a STAT table, i.e. modern fonts.
        this.applyTrak = font.trak !== undefined && font.hasStat;
        let machineKerning = false;
        let crossKerning = false;
        for (const sub of kern) {
            if (sub.format === 1)
                machineKerning = true;
            if (sub.crossStream)
                crossKerning = true;
        }
        this.zeroMarks = scriptZeroMarks && !applyKerx && (!applyKern || !machineKerning);
        this.hasGposMark = map.oneMask(TAG_MARK) !== 0;
        const adjust = !this.applyGpos && !applyKerx && (!applyKern || !crossKerning);
        this.fallbackMarkPositioning = adjust && scriptFallbackPosition;
        // Apple Color Emoji expects no mark adjustment with morx (harfbuzz#2967).
        this.adjustMarkPositioningWhenZeroing = adjust && !this.applyMorx;
        this.aatMap = this.applyMorx ? aat().compileAatMap(font, normalizeLanguage(language), []) : [];
        this.data = complex.createData?.(this, font);
    }
    /** True when this plan was made for the same request. */
    matches(direction, script, language, features) {
        if (direction !== this.direction || script !== this.script || language !== this.language)
            return false;
        const own = this.features;
        if (features.length !== own.length)
            return false;
        for (let i = 0; i < own.length; i++) {
            const a = own[i];
            const b = features[i];
            if (a.tag !== b.tag || a.value !== b.value || isGlobalFeature(a) !== isGlobalFeature(b))
                return false;
        }
        return true;
    }
}
