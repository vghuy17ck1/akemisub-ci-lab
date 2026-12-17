// Raw OpenType layout access (GSUB, GPOS, GDEF) for the shaper: plain functions over a DataView
// with absolute offsets, following read-fonts and HarfBuzz. Variation deltas are zero at the
// default instance, so VariationIndex tables read as no adjustment.
import { malformed } from './errors.js';
export function readLayoutHeader(view, offset, length, table) {
    if (length < 10)
        throw malformed(table, 'header is truncated');
    const major = view.getUint16(offset);
    const minor = view.getUint16(offset + 2);
    if (major !== 1)
        throw malformed(table, `unsupported version ${major}.${minor}`);
    const at = (rel) => (rel === 0 ? 0 : offset + rel);
    let featureVariations = 0;
    if (minor >= 1 && length >= 14)
        featureVariations = at(view.getUint32(offset + 10));
    return {
        view: boundedView(view, offset + length),
        offset,
        scriptList: at(view.getUint16(offset + 4)),
        featureList: at(view.getUint16(offset + 6)),
        lookupList: at(view.getUint16(offset + 8)),
        featureVariations,
    };
}
/** The same bytes, cut off at `end`. Offsets stay absolute. */
export function boundedView(view, end) {
    return new DataView(view.buffer, view.byteOffset, Math.min(view.byteLength, end));
}
/**
 * Walks the script, feature and lookup lists a shape plan reads. A list that runs past the table
 * throws RangeError; lookups are checked later, when they are first applied.
 */
export function checkLayoutLists(header) {
    const view = header.view;
    const scripts = recordCount(view, header.scriptList);
    for (let s = 0; s < scripts; s++) {
        const script = recordOffset(view, header.scriptList, s);
        const langs = langSysList(script);
        const n = recordCount(view, langs);
        for (let l = -1; l < n; l++) {
            // LangSys offsets are relative to the script table.
            const sys = l < 0 ? defaultLangSys(view, script) : script + view.getUint16(langs + 6 + l * 6);
            if (sys === 0)
                continue;
            const count = langSysFeatureCount(view, sys);
            if (count > 0)
                langSysFeatureIndex(view, sys, count - 1);
        }
    }
    const features = recordCount(view, header.featureList);
    for (let f = 0; f < features; f++) {
        const feature = recordOffset(view, header.featureList, f);
        const count = featureLookupCount(view, feature);
        if (count > 0)
            featureLookupIndex(view, feature, count - 1);
    }
    const lookups = lookupCount(view, header.lookupList);
    if (lookups > 0)
        view.getUint16(header.lookupList + lookups * 2);
    const variation = defaultFeatureVariation(view, header.featureVariations);
    if (variation >= 0 && features > 0)
        featureSubstitution(view, header.featureVariations, variation, features - 1);
}
/** Reads the last entry of a coverage table, so a truncated one throws RangeError. */
export function checkCoverage(view, coverage) {
    const format = view.getUint16(coverage);
    const count = view.getUint16(coverage + 2);
    if (count > 0)
        view.getUint16(coverage + 2 + count * (format === 2 ? 6 : 2));
}
/** Reads the last entry of a class definition, so a truncated one throws RangeError. */
export function checkClassDef(view, classDef) {
    if (classDef === 0)
        return;
    const format = view.getUint16(classDef);
    if (format === 1) {
        const count = view.getUint16(classDef + 4);
        if (count > 0)
            view.getUint16(classDef + 4 + count * 2);
    }
    else if (format === 2) {
        const count = view.getUint16(classDef + 2);
        if (count > 0)
            view.getUint16(classDef + 2 + count * 6);
    }
}
// Script, feature and language system lists share one shape: count, then (tag, Offset16) records.
export function recordCount(view, list) {
    return list === 0 ? 0 : view.getUint16(list);
}
export function recordTag(view, list, index) {
    return view.getUint32(list + 2 + index * 6);
}
/** Absolute offset of record `index`, relative to the list itself. */
export function recordOffset(view, list, index) {
    return list + view.getUint16(list + 6 + index * 6);
}
/** Index of the first record with `tag`, or -1. */
export function findRecord(view, list, tag) {
    const n = recordCount(view, list);
    for (let i = 0; i < n; i++)
        if (recordTag(view, list, i) === tag)
            return i;
    return -1;
}
/** Script table: default LangSys offset (0 when absent). LangSys records follow at script + 2. */
export function defaultLangSys(view, script) {
    const rel = view.getUint16(script);
    return rel === 0 ? 0 : script + rel;
}
export function langSysList(script) {
    return script + 2;
}
/** LangSys: required feature index, 0xffff for none. */
export function requiredFeatureIndex(view, langSys) {
    return view.getUint16(langSys + 2);
}
export function langSysFeatureCount(view, langSys) {
    return view.getUint16(langSys + 4);
}
export function langSysFeatureIndex(view, langSys, i) {
    return view.getUint16(langSys + 6 + i * 2);
}
/** Feature table: lookup count, then lookup indices after a featureParams offset. */
export function featureLookupCount(view, feature) {
    return view.getUint16(feature + 2);
}
export function featureLookupIndex(view, feature, i) {
    return view.getUint16(feature + 4 + i * 2);
}
export function lookupCount(view, lookupList) {
    return lookupList === 0 ? 0 : view.getUint16(lookupList);
}
export function lookupOffset(view, lookupList, index) {
    return lookupList + view.getUint16(lookupList + 2 + index * 2);
}
export function lookupType(view, lookup) {
    return view.getUint16(lookup);
}
export function lookupFlag(view, lookup) {
    return view.getUint16(lookup + 2);
}
export function subtableCount(view, lookup) {
    return view.getUint16(lookup + 4);
}
/** MarkFilteringSet, or -1 when lookupFlag bit 0x10 is clear. */
export function markFilteringSet(view, lookup) {
    if ((lookupFlag(view, lookup) & 0x10) === 0)
        return -1;
    return view.getUint16(lookup + 6 + subtableCount(view, lookup) * 2);
}
/** Extension lookup types: 7 in GSUB, 9 in GPOS. */
export const GSUB_EXTENSION = 7;
export const GPOS_EXTENSION = 9;
/**
 * Absolute offset of subtable `i`, following an Extension subtable to its target.
 * `out[0]` receives the effective lookup type.
 */
export function lookupSubtable(view, lookup, i, extensionType, out) {
    const type = lookupType(view, lookup);
    const subtable = lookup + view.getUint16(lookup + 6 + i * 2);
    if (type !== extensionType) {
        out[0] = type;
        return subtable;
    }
    out[0] = view.getUint16(subtable + 2);
    return subtable + view.getUint32(subtable + 4);
}
/** Coverage index of `glyph`, or -1 (formats 1 and 2). */
export function coverageIndex(view, coverage, glyph) {
    const format = view.getUint16(coverage);
    const count = view.getUint16(coverage + 2);
    if (format === 1) {
        let lo = 0;
        let hi = count - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >>> 1;
            const g = view.getUint16(coverage + 4 + mid * 2);
            if (g < glyph)
                lo = mid + 1;
            else if (g > glyph)
                hi = mid - 1;
            else
                return mid;
        }
        return -1;
    }
    if (format === 2) {
        let lo = 0;
        let hi = count - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >>> 1;
            const r = coverage + 4 + mid * 6;
            if (view.getUint16(r + 2) < glyph)
                lo = mid + 1;
            else if (view.getUint16(r) > glyph)
                hi = mid - 1;
            else
                return view.getUint16(r + 4) + glyph - view.getUint16(r);
        }
        return -1;
    }
    return -1;
}
/** Class of `glyph` in a ClassDef table (formats 1 and 2); 0 when not listed. */
export function classValue(view, classDef, glyph) {
    if (classDef === 0)
        return 0;
    const format = view.getUint16(classDef);
    if (format === 1) {
        const start = view.getUint16(classDef + 2);
        const count = view.getUint16(classDef + 4);
        const i = glyph - start;
        return i >= 0 && i < count ? view.getUint16(classDef + 6 + i * 2) : 0;
    }
    if (format === 2) {
        let lo = 0;
        let hi = view.getUint16(classDef + 2) - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >>> 1;
            const r = classDef + 4 + mid * 6;
            if (view.getUint16(r + 2) < glyph)
                lo = mid + 1;
            else if (view.getUint16(r) > glyph)
                hi = mid - 1;
            else
                return view.getUint16(r + 4);
        }
    }
    return 0;
}
/** Byte size of a ValueRecord with `format`. */
export function valueRecordSize(format) {
    let bits = format & 0xff;
    let n = 0;
    while (bits !== 0) {
        n += bits & 1;
        bits >>>= 1;
    }
    return n * 2;
}
/**
 * Reads a ValueRecord into out[0..3] as xPlacement, yPlacement, xAdvance, yAdvance in font units,
 * and the device adjustments in pixels at `ppem` into out[4..7]. Device offsets are from `base`.
 */
export function readValueRecord(view, record, format, base, ppem, out) {
    let p = record;
    for (let bit = 0; bit < 4; bit++) {
        if (format & (1 << bit)) {
            out[bit] = view.getInt16(p);
            p += 2;
        }
        else {
            out[bit] = 0;
        }
    }
    for (let bit = 4; bit < 8; bit++) {
        if (format & (1 << bit)) {
            const rel = view.getUint16(p);
            out[bit] = rel === 0 ? 0 : devicePixels(view, base + rel, ppem);
            p += 2;
        }
        else {
            out[bit] = 0;
        }
    }
}
/**
 * Anchor into out: [x, y, anchorPoint or -1, xDevicePixels, yDevicePixels] (formats 1 to 3).
 */
export function readAnchor(view, anchor, ppem, out) {
    const format = view.getUint16(anchor);
    out[0] = view.getInt16(anchor + 2);
    out[1] = view.getInt16(anchor + 4);
    out[2] = format === 2 ? view.getUint16(anchor + 6) : -1;
    out[3] = 0;
    out[4] = 0;
    if (format === 3) {
        const x = view.getUint16(anchor + 6);
        const y = view.getUint16(anchor + 8);
        if (x !== 0)
            out[3] = devicePixels(view, anchor + x, ppem);
        if (y !== 0)
            out[4] = devicePixels(view, anchor + y, ppem);
    }
}
/** Device table delta in pixels at `ppem` (HarfBuzz get_delta_pixels); 0 for VariationIndex. */
export function devicePixels(view, device, ppem) {
    const startSize = view.getUint16(device);
    const endSize = view.getUint16(device + 2);
    const f = view.getUint16(device + 4);
    if (f < 1 || f > 3 || ppem === 0 || ppem < startSize || ppem > endSize)
        return 0;
    const s = ppem - startSize;
    const word = view.getUint16(device + 6 + (s >> (4 - f)) * 2);
    const bits = word >>> (16 - (((s & ((1 << (4 - f)) - 1)) + 1) << f));
    const mask = 0xffff >>> (16 - (1 << f));
    let delta = bits & mask;
    if (delta >= (mask + 1) >>> 1)
        delta -= mask + 1;
    return delta;
}
/**
 * FeatureVariations record that applies at the default instance, or -1. Every axis sits at 0, so a
 * condition matches when its range contains 0.
 */
export function defaultFeatureVariation(view, featureVariations) {
    if (featureVariations === 0)
        return -1;
    const count = view.getUint32(featureVariations + 4);
    for (let i = 0; i < count; i++) {
        const rec = featureVariations + 8 + i * 8;
        const conditionSetRel = view.getUint32(rec);
        if (conditionSetRel === 0)
            return i;
        const set = featureVariations + conditionSetRel;
        const n = view.getUint16(set);
        let all = true;
        for (let c = 0; c < n && all; c++) {
            const condition = set + view.getUint32(set + 2 + c * 4);
            // Format 1: axis index, filterRangeMin and filterRangeMax in F2Dot14.
            all =
                view.getUint16(condition) === 1 &&
                    view.getInt16(condition + 4) <= 0 &&
                    view.getInt16(condition + 6) >= 0;
        }
        if (all)
            return i;
    }
    return -1;
}
/** Substitute feature table for `featureIndex` in FeatureVariations record `record`, or 0. */
export function featureSubstitution(view, featureVariations, record, featureIndex) {
    const rel = view.getUint32(featureVariations + 8 + record * 8 + 4);
    if (rel === 0)
        return 0;
    const subst = featureVariations + rel;
    const count = view.getUint16(subst + 4);
    let lo = 0;
    let hi = count - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >>> 1;
        const r = subst + 6 + mid * 6;
        const index = view.getUint16(r);
        if (index < featureIndex)
            lo = mid + 1;
        else if (index > featureIndex)
            hi = mid - 1;
        else
            return subst + view.getUint32(r + 2);
    }
    return 0;
}
/** GDEF glyph class values. */
export const GLYPH_CLASS_BASE = 1;
export const GLYPH_CLASS_LIGATURE = 2;
export const GLYPH_CLASS_MARK = 3;
export const GLYPH_CLASS_COMPONENT = 4;
/** GDEF table, versions 1.0 to 1.3. */
export class Gdef {
    view;
    glyphClassDef;
    attachList;
    ligCaretList;
    markAttachClassDef;
    markGlyphSets;
    itemVariationStore;
    constructor(view, offset, length) {
        if (length < 12)
            throw malformed('GDEF', 'header is truncated');
        const major = view.getUint16(offset);
        const minor = view.getUint16(offset + 2);
        if (major !== 1)
            throw malformed('GDEF', `unsupported version ${major}.${minor}`);
        const at = (rel) => (rel === 0 ? 0 : offset + rel);
        this.view = boundedView(view, offset + length);
        this.glyphClassDef = at(view.getUint16(offset + 4));
        this.attachList = at(view.getUint16(offset + 6));
        this.ligCaretList = at(view.getUint16(offset + 8));
        this.markAttachClassDef = at(view.getUint16(offset + 10));
        this.markGlyphSets = minor >= 2 && length >= 14 ? at(view.getUint16(offset + 12)) : 0;
        this.itemVariationStore = minor >= 3 && length >= 18 ? at(view.getUint32(offset + 14)) : 0;
    }
    /** Throws RangeError when a table the shaper reads for every glyph is truncated. */
    check() {
        const view = this.view;
        checkClassDef(view, this.glyphClassDef);
        checkClassDef(view, this.markAttachClassDef);
        const sets = this.markGlyphSets;
        if (sets === 0)
            return;
        const count = view.getUint16(sets + 2);
        for (let i = 0; i < count; i++)
            checkCoverage(view, sets + view.getUint32(sets + 4 + i * 4));
    }
    glyphClass(glyph) {
        return classValue(this.view, this.glyphClassDef, glyph);
    }
    markAttachClass(glyph) {
        return classValue(this.view, this.markAttachClassDef, glyph);
    }
    /** True when mark glyph set `set` covers `glyph`. */
    markSetCovers(set, glyph) {
        const sets = this.markGlyphSets;
        if (sets === 0 || set >= this.view.getUint16(sets + 2))
            return false;
        const coverage = sets + this.view.getUint32(sets + 4 + set * 4);
        return coverageIndex(this.view, coverage, glyph) >= 0;
    }
}
