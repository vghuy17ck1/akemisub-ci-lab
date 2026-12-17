import { classValue, coverageIndex, defaultLangSys, featureLookupCount, featureLookupIndex, featureSubstitution, findRecord, GPOS_EXTENSION, GSUB_EXTENSION, langSysFeatureCount, langSysFeatureIndex, langSysList, lookupCount, lookupOffset, lookupType, recordCount, recordOffset, recordTag, requiredFeatureIndex, subtableCount, valueRecordSize, } from '../layout.js';
import { scriptTags } from '../shape/script.js';
import { wouldApplySubtable } from '../shape/would-apply.js';
import { tag } from '../tag.js';
import { HANI_DFLT_STYLE, LATN_DFLT_STYLE, SCRIPTS, STYLES, } from './styles-data.js';
export const STYLE_MASK = 0x01ff;
export const UNASSIGNED = STYLE_MASK;
export const DIGIT_FLAG = 0x0200;
export const NON_BASE_FLAG = 0x0400;
const HAS_CMAP_FLAG = 0x0800;
const TAG_DFLT = tag('DFLT');
const MAX_NESTING_DEPTH = 64;
const MAX_CLOSURE_STAGES = 32;
class GlyphBitset {
    words;
    limit;
    count = 0;
    constructor(limit) {
        this.limit = limit;
        this.words = new Uint32Array((limit + 31) >>> 5);
    }
    clear() {
        this.words.fill(0);
        this.count = 0;
    }
    has(g) {
        if (g < 0 || g >= this.limit)
            return false;
        return (this.words[g >>> 5] & (1 << (g & 31))) !== 0;
    }
    add(g) {
        if (g < 0 || g >= this.limit)
            return;
        const w = g >>> 5;
        const bit = 1 << (g & 31);
        const cur = this.words[w];
        if ((cur & bit) === 0) {
            this.words[w] = cur | bit;
            this.count++;
        }
    }
    subtract(other) {
        const a = this.words;
        const b = other.words;
        const len = Math.min(a.length, b.length);
        for (let i = 0; i < len; i++) {
            const removed = a[i] & b[i];
            if (removed !== 0) {
                a[i] = a[i] & ~removed;
                this.count -= popcount32(removed);
            }
        }
    }
    forEach(fn) {
        const words = this.words;
        for (let w = 0; w < words.length; w++) {
            let word = words[w];
            const base = w << 5;
            while (word !== 0) {
                const tz = 31 - Math.clz32(word & -word);
                fn(base + tz);
                word &= word - 1;
            }
        }
    }
}
function popcount32(x) {
    x -= (x >>> 1) & 0x55555555;
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}
function buildOtScriptTags(hbTag, defaultScript) {
    if (hbTag === 0)
        return defaultScript ? [TAG_DFLT] : [];
    const tags = scriptTags(hbTag);
    const out = tags.slice(0, 3);
    if (defaultScript) {
        if (out.length === 0)
            out.push(TAG_DFLT);
        else if (out.length === 1)
            out.push(TAG_DFLT);
        else if (out[1] !== TAG_DFLT) {
            if (out.length < 3)
                out.push(TAG_DFLT);
            else
                out[2] = TAG_DFLT;
        }
    }
    else if (out.length > 0 && out[0] === TAG_DFLT) {
        return [];
    }
    return out;
}
// Mirrors hb_ot_layout_collect_lookups for script tags and an optional single feature tag.
function collectLookups(header, otTags, featureTag) {
    if (otTags.length === 0 ||
        header.scriptList === 0 ||
        header.featureList === 0 ||
        header.lookupList === 0) {
        return [];
    }
    const v = header.view;
    const featureSet = new Set();
    const collectLangSys = (sys) => {
        if (sys === 0)
            return;
        if (featureTag === 0) {
            const req = requiredFeatureIndex(v, sys);
            if (req !== 0xffff)
                featureSet.add(req);
        }
        const n = langSysFeatureCount(v, sys);
        for (let i = 0; i < n; i++) {
            const fIdx = langSysFeatureIndex(v, sys, i);
            if (featureTag === 0 || recordTag(v, header.featureList, fIdx) === featureTag) {
                featureSet.add(fIdx);
            }
        }
    };
    for (let s = 0; s < otTags.length; s++) {
        const scIdx = findRecord(v, header.scriptList, otTags[s]);
        if (scIdx < 0)
            continue;
        const sc = recordOffset(v, header.scriptList, scIdx);
        collectLangSys(defaultLangSys(v, sc));
        const langs = langSysList(sc);
        const lc = recordCount(v, langs);
        for (let l = 0; l < lc; l++) {
            collectLangSys(sc + v.getUint16(langs + 6 + l * 6));
        }
    }
    if (featureSet.size === 0)
        return [];
    const featTotal = recordCount(v, header.featureList);
    const lookupTotal = lookupCount(v, header.lookupList);
    const lookups = new Set();
    const fvCount = header.featureVariations !== 0 ? v.getUint32(header.featureVariations + 4) : 0;
    const addFeatureLookups = (tableOffset) => {
        const cnt = featureLookupCount(v, tableOffset);
        for (let i = 0; i < cnt; i++) {
            const l = featureLookupIndex(v, tableOffset, i);
            if (l < lookupTotal)
                lookups.add(l);
        }
    };
    for (const fIdx of featureSet) {
        if (fIdx >= featTotal)
            continue;
        addFeatureLookups(recordOffset(v, header.featureList, fIdx));
        for (let r = 0; r < fvCount; r++) {
            const alt = featureSubstitution(v, header.featureVariations, r, fIdx);
            if (alt !== 0)
                addFeatureLookups(alt);
        }
    }
    return Array.from(lookups).sort((a, b) => a - b);
}
function forEachCoveredGlyph(v, cov, fn) {
    const fmt = v.getUint16(cov);
    const cnt = v.getUint16(cov + 2);
    if (fmt === 1) {
        for (let i = 0; i < cnt; i++)
            fn(v.getUint16(cov + 4 + i * 2), i);
    }
    else if (fmt === 2) {
        for (let i = 0; i < cnt; i++) {
            const r = cov + 4 + i * 6;
            const start = v.getUint16(r);
            const end = v.getUint16(r + 2);
            const startCov = v.getUint16(r + 4);
            for (let g = start; g <= end; g++)
                fn(g, startCov + (g - start));
        }
    }
}
function addCoverageToSet(v, cov, set) {
    if (cov === 0)
        return;
    forEachCoveredGlyph(v, cov, (g) => set.add(g));
}
function addClassDefGlyphsToSet(v, classDef, set) {
    if (classDef === 0)
        return;
    const fmt = v.getUint16(classDef);
    if (fmt === 1) {
        const start = v.getUint16(classDef + 2);
        const cnt = v.getUint16(classDef + 4);
        for (let i = 0; i < cnt; i++) {
            if (v.getUint16(classDef + 6 + i * 2) !== 0)
                set.add(start + i);
        }
    }
    else if (fmt === 2) {
        const cnt = v.getUint16(classDef + 2);
        for (let i = 0; i < cnt; i++) {
            const r = classDef + 4 + i * 6;
            if (v.getUint16(r + 4) === 0)
                continue;
            const start = v.getUint16(r);
            const end = v.getUint16(r + 2);
            for (let g = start; g <= end; g++)
                set.add(g);
        }
    }
}
function coverageIntersectsSet(v, cov, set) {
    const fmt = v.getUint16(cov);
    const cnt = v.getUint16(cov + 2);
    if (fmt === 1) {
        for (let i = 0; i < cnt; i++) {
            if (set.has(v.getUint16(cov + 4 + i * 2)))
                return true;
        }
    }
    else if (fmt === 2) {
        for (let i = 0; i < cnt; i++) {
            const r = cov + 4 + i * 6;
            const start = v.getUint16(r);
            const end = v.getUint16(r + 2);
            for (let g = start; g <= end; g++) {
                if (set.has(g))
                    return true;
            }
        }
    }
    return false;
}
function classIntersectsSet(v, classDef, targetClass, set, limit) {
    if (targetClass === 0 || classDef === 0) {
        let matched = false;
        set.forEach((g) => {
            if (!matched && g < limit && classValue(v, classDef, g) === targetClass)
                matched = true;
        });
        return matched;
    }
    const fmt = v.getUint16(classDef);
    if (fmt === 1) {
        const start = v.getUint16(classDef + 2);
        const cnt = v.getUint16(classDef + 4);
        for (let i = 0; i < cnt; i++) {
            if (v.getUint16(classDef + 6 + i * 2) === targetClass && set.has(start + i))
                return true;
        }
        return false;
    }
    if (fmt === 2) {
        const cnt = v.getUint16(classDef + 2);
        for (let i = 0; i < cnt; i++) {
            const r = classDef + 4 + i * 6;
            if (v.getUint16(r + 4) !== targetClass)
                continue;
            const start = v.getUint16(r);
            const end = v.getUint16(r + 2);
            for (let g = start; g <= end; g++) {
                if (set.has(g))
                    return true;
            }
        }
    }
    return false;
}
function resolveSubtable(v, lookup, i, extType) {
    let type = lookupType(v, lookup);
    let sub = lookup + v.getUint16(lookup + 6 + i * 2);
    if (type === extType) {
        type = v.getUint16(sub + 2);
        sub += v.getUint32(sub + 4);
    }
    return { type, sub };
}
function subtableFirstCoverage(v, type, sub) {
    if (type === 5 && v.getUint16(sub) === 3) {
        return v.getUint16(sub + 2) === 0 ? 0 : sub + v.getUint16(sub + 6);
    }
    if (type === 6 && v.getUint16(sub) === 3) {
        const bt = v.getUint16(sub + 2);
        const inAt = sub + 4 + bt * 2;
        return v.getUint16(inAt) === 0 ? 0 : sub + v.getUint16(inAt + 2);
    }
    const rel = v.getUint16(sub + 2);
    return rel === 0 ? 0 : sub + rel;
}
function anyLookupWouldSubstitute(header, lookups, glyph) {
    if (glyph === 0)
        return false;
    const v = header.view;
    const total = lookupCount(v, header.lookupList);
    const seq = [glyph];
    for (let i = 0; i < lookups.length; i++) {
        const idx = lookups[i];
        if (idx >= total)
            continue;
        const lookup = lookupOffset(v, header.lookupList, idx);
        const sc = subtableCount(v, lookup);
        for (let s = 0; s < sc; s++) {
            try {
                const { type, sub } = resolveSubtable(v, lookup, s, GSUB_EXTENSION);
                const cov = subtableFirstCoverage(v, type, sub);
                if (cov === 0)
                    continue;
                if ((type === 5 || type === 6) && v.getUint16(sub) === 2) {
                    if (coverageIndex(v, cov, glyph) < 0)
                        continue;
                }
                if (wouldApplySubtable(v, type, sub, cov, seq, 1, true))
                    return true;
            }
            catch (e) {
                if (!(e instanceof RangeError))
                    throw e;
            }
        }
    }
    return false;
}
// HarfBuzz hb_ot_layout_lookups_substitute_closure for GSUB types 1..8.
function gsubSubstituteClosure(header, lookups, glyphs) {
    const v = header.view;
    const total = lookupCount(v, header.lookupList);
    const scratchSets = [];
    const getScratch = (depth) => {
        let s = scratchSets[depth];
        if (!s) {
            s = new GlyphBitset(glyphs.limit);
            scratchSets[depth] = s;
        }
        return s;
    };
    const applyLookup = (lookupIdx, active, depth) => {
        if (depth >= MAX_NESTING_DEPTH || lookupIdx >= total)
            return;
        const lookup = lookupOffset(v, header.lookupList, lookupIdx);
        const sc = subtableCount(v, lookup);
        for (let s = 0; s < sc; s++) {
            try {
                const { type, sub } = resolveSubtable(v, lookup, s, GSUB_EXTENSION);
                switch (type) {
                    case 1: {
                        const fmt = v.getUint16(sub);
                        const cov = sub + v.getUint16(sub + 2);
                        if (fmt === 1) {
                            const delta = v.getInt16(sub + 4);
                            forEachCoveredGlyph(v, cov, (g) => {
                                if (active.has(g))
                                    glyphs.add((g + delta) & 0xffff);
                            });
                        }
                        else if (fmt === 2) {
                            const substCount = v.getUint16(sub + 4);
                            forEachCoveredGlyph(v, cov, (g, idx) => {
                                if (idx < substCount && active.has(g))
                                    glyphs.add(v.getUint16(sub + 6 + idx * 2));
                            });
                        }
                        break;
                    }
                    case 2:
                    case 3: {
                        if (v.getUint16(sub) !== 1)
                            break;
                        const cov = sub + v.getUint16(sub + 2);
                        const setCount = v.getUint16(sub + 4);
                        forEachCoveredGlyph(v, cov, (g, idx) => {
                            if (idx >= setCount || !active.has(g))
                                return;
                            const entry = sub + v.getUint16(sub + 6 + idx * 2);
                            const n = v.getUint16(entry);
                            for (let k = 0; k < n; k++)
                                glyphs.add(v.getUint16(entry + 2 + k * 2));
                        });
                        break;
                    }
                    case 4: {
                        if (v.getUint16(sub) !== 1)
                            break;
                        const cov = sub + v.getUint16(sub + 2);
                        const setCount = v.getUint16(sub + 4);
                        forEachCoveredGlyph(v, cov, (g, idx) => {
                            if (idx >= setCount || !active.has(g))
                                return;
                            const lset = sub + v.getUint16(sub + 6 + idx * 2);
                            const lcnt = v.getUint16(lset);
                            for (let l = 0; l < lcnt; l++) {
                                const lig = lset + v.getUint16(lset + 2 + l * 2);
                                const ligG = v.getUint16(lig);
                                const compCount = v.getUint16(lig + 2);
                                let ok = true;
                                for (let c = 1; c < compCount && ok; c++) {
                                    if (!glyphs.has(v.getUint16(lig + 4 + (c - 1) * 2)))
                                        ok = false;
                                }
                                if (ok)
                                    glyphs.add(ligG);
                            }
                        });
                        break;
                    }
                    case 5:
                        closureContext(sub, false, active, depth);
                        break;
                    case 6:
                        closureContext(sub, true, active, depth);
                        break;
                    case 8: {
                        if (v.getUint16(sub) !== 1)
                            break;
                        const cov = sub + v.getUint16(sub + 2);
                        const btCount = v.getUint16(sub + 4);
                        let p = sub + 6;
                        let ok = true;
                        for (let b = 0; b < btCount && ok; b++) {
                            if (!coverageIntersectsSet(v, sub + v.getUint16(p), glyphs))
                                ok = false;
                            p += 2;
                        }
                        const laCount = v.getUint16(p);
                        p += 2;
                        for (let l = 0; l < laCount && ok; l++) {
                            if (!coverageIntersectsSet(v, sub + v.getUint16(p), glyphs))
                                ok = false;
                            p += 2;
                        }
                        if (!ok)
                            break;
                        const subCount = v.getUint16(p);
                        p += 2;
                        forEachCoveredGlyph(v, cov, (g, idx) => {
                            if (idx < subCount && active.has(g))
                                glyphs.add(v.getUint16(p + idx * 2));
                        });
                        break;
                    }
                }
            }
            catch (e) {
                if (!(e instanceof RangeError))
                    throw e;
            }
        }
    };
    const closureContext = (sub, chained, active, depth) => {
        const fmt = v.getUint16(sub);
        if (fmt === 1) {
            const cov = sub + v.getUint16(sub + 2);
            const rsCount = v.getUint16(sub + 4);
            forEachCoveredGlyph(v, cov, (g, idx) => {
                if (idx >= rsCount || !active.has(g))
                    return;
                const setRel = v.getUint16(sub + 6 + idx * 2);
                if (setRel === 0)
                    return;
                const rset = sub + setRel;
                const rcnt = v.getUint16(rset);
                for (let r = 0; r < rcnt; r++) {
                    const rule = rset + v.getUint16(rset + 2 + r * 2);
                    let p = rule;
                    let ok = true;
                    if (chained) {
                        const bt = v.getUint16(p);
                        p += 2;
                        for (let b = 0; b < bt && ok; b++) {
                            if (!glyphs.has(v.getUint16(p)))
                                ok = false;
                            p += 2;
                        }
                    }
                    const inCount = v.getUint16(p);
                    let nSubst = chained ? 0 : v.getUint16(p + 2);
                    const inStart = p + (chained ? 2 : 4);
                    p = inStart + Math.max(0, inCount - 1) * 2;
                    for (let k = 0; k < inCount - 1 && ok; k++) {
                        if (!glyphs.has(v.getUint16(inStart + k * 2)))
                            ok = false;
                    }
                    if (chained) {
                        const la = v.getUint16(p);
                        p += 2;
                        for (let l = 0; l < la && ok; l++) {
                            if (!glyphs.has(v.getUint16(p)))
                                ok = false;
                            p += 2;
                        }
                        nSubst = v.getUint16(p);
                        p += 2;
                    }
                    if (!ok || nSubst === 0 || inCount === 0)
                        continue;
                    for (let q = 0; q < nSubst; q++) {
                        const seqIdx = v.getUint16(p + q * 4);
                        const lkIdx = v.getUint16(p + q * 4 + 2);
                        if (seqIdx >= inCount)
                            continue;
                        const target = seqIdx === 0 ? g : v.getUint16(inStart + (seqIdx - 1) * 2);
                        const nextActive = getScratch(depth);
                        nextActive.clear();
                        nextActive.add(target);
                        applyLookup(lkIdx, nextActive, depth + 1);
                    }
                }
            });
        }
        else if (fmt === 2) {
            const cov = sub + v.getUint16(sub + 2);
            const btDef = chained ? (v.getUint16(sub + 4) === 0 ? 0 : sub + v.getUint16(sub + 4)) : 0;
            const inDefOff = v.getUint16(sub + (chained ? 6 : 4));
            const inDef = inDefOff === 0 ? 0 : sub + inDefOff;
            const laDef = chained ? (v.getUint16(sub + 8) === 0 ? 0 : sub + v.getUint16(sub + 8)) : 0;
            const rsAt = chained ? 10 : 6;
            const rsCount = v.getUint16(sub + rsAt);
            for (let c0 = 0; c0 < rsCount; c0++) {
                const setRel = v.getUint16(sub + rsAt + 2 + c0 * 2);
                if (setRel === 0)
                    continue;
                // Require at least one glyph matching c0 in (active ∩ coverage).
                let c0HasActive = false;
                forEachCoveredGlyph(v, cov, (g) => {
                    if (!c0HasActive && active.has(g) && classValue(v, inDef, g) === c0)
                        c0HasActive = true;
                });
                if (!c0HasActive)
                    continue;
                const rset = sub + setRel;
                const rcnt = v.getUint16(rset);
                for (let r = 0; r < rcnt; r++) {
                    const rule = rset + v.getUint16(rset + 2 + r * 2);
                    let p = rule;
                    let ok = true;
                    if (chained) {
                        const bt = v.getUint16(p);
                        p += 2;
                        for (let b = 0; b < bt && ok; b++) {
                            if (!classIntersectsSet(v, btDef, v.getUint16(p), glyphs, glyphs.limit))
                                ok = false;
                            p += 2;
                        }
                    }
                    const inCount = v.getUint16(p);
                    const substCount = chained ? 0 : v.getUint16(p + 2);
                    const inStart = p + (chained ? 2 : 4);
                    p = inStart + Math.max(0, inCount - 1) * 2;
                    for (let k = 0; k < inCount - 1 && ok; k++) {
                        if (!classIntersectsSet(v, inDef, v.getUint16(inStart + k * 2), glyphs, glyphs.limit)) {
                            ok = false;
                        }
                    }
                    let nSubst = substCount;
                    if (chained) {
                        const la = v.getUint16(p);
                        p += 2;
                        for (let l = 0; l < la && ok; l++) {
                            if (!classIntersectsSet(v, laDef, v.getUint16(p), glyphs, glyphs.limit))
                                ok = false;
                            p += 2;
                        }
                        nSubst = v.getUint16(p);
                        p += 2;
                    }
                    if (!ok || nSubst === 0)
                        continue;
                    for (let q = 0; q < nSubst; q++) {
                        const seqIdx = v.getUint16(p + q * 4);
                        const lkIdx = v.getUint16(p + q * 4 + 2);
                        const nextActive = getScratch(depth);
                        nextActive.clear();
                        if (seqIdx === 0) {
                            forEachCoveredGlyph(v, cov, (g) => {
                                if (active.has(g) && classValue(v, inDef, g) === c0)
                                    nextActive.add(g);
                            });
                        }
                        else if (seqIdx < inCount) {
                            const cls = v.getUint16(inStart + (seqIdx - 1) * 2);
                            if (cls === 0 || inDef === 0) {
                                glyphs.forEach((g) => {
                                    if (classValue(v, inDef, g) === cls)
                                        nextActive.add(g);
                                });
                            }
                            else {
                                addClassByValue(v, inDef, cls, glyphs, nextActive);
                            }
                        }
                        applyLookup(lkIdx, nextActive, depth + 1);
                    }
                }
            }
        }
        else if (fmt === 3) {
            let p = sub + 2;
            let ok = true;
            if (chained) {
                const bt = v.getUint16(p);
                p += 2;
                for (let b = 0; b < bt && ok; b++) {
                    if (!coverageIntersectsSet(v, sub + v.getUint16(p), glyphs))
                        ok = false;
                    p += 2;
                }
            }
            const inCount = v.getUint16(p);
            const substCountDirect = chained ? 0 : v.getUint16(p + 2);
            const inCovs = p + (chained ? 2 : 4);
            p = inCovs + inCount * 2;
            for (let k = 0; k < inCount && ok; k++) {
                const cov = sub + v.getUint16(inCovs + k * 2);
                if (!coverageIntersectsSet(v, cov, k === 0 ? active : glyphs))
                    ok = false;
            }
            let nSubst = substCountDirect;
            if (chained) {
                const la = v.getUint16(p);
                p += 2;
                for (let l = 0; l < la && ok; l++) {
                    if (!coverageIntersectsSet(v, sub + v.getUint16(p), glyphs))
                        ok = false;
                    p += 2;
                }
                nSubst = v.getUint16(p);
                p += 2;
            }
            if (!ok || nSubst === 0 || inCount === 0)
                return;
            for (let q = 0; q < nSubst; q++) {
                const seqIdx = v.getUint16(p + q * 4);
                const lkIdx = v.getUint16(p + q * 4 + 2);
                if (seqIdx >= inCount)
                    continue;
                const cov = sub + v.getUint16(inCovs + seqIdx * 2);
                const src = seqIdx === 0 ? active : glyphs;
                const nextActive = getScratch(depth);
                nextActive.clear();
                forEachCoveredGlyph(v, cov, (g) => {
                    if (src.has(g))
                        nextActive.add(g);
                });
                applyLookup(lkIdx, nextActive, depth + 1);
            }
        }
    };
    let stage = 0;
    let prevCount = -1;
    while (stage < MAX_CLOSURE_STAGES && glyphs.count !== prevCount) {
        prevCount = glyphs.count;
        for (let i = 0; i < lookups.length; i++) {
            applyLookup(lookups[i], glyphs, 0);
        }
        stage++;
    }
}
function addClassByValue(v, classDef, target, filter, out) {
    const fmt = v.getUint16(classDef);
    if (fmt === 1) {
        const start = v.getUint16(classDef + 2);
        const cnt = v.getUint16(classDef + 4);
        for (let i = 0; i < cnt; i++) {
            if (v.getUint16(classDef + 6 + i * 2) === target && filter.has(start + i))
                out.add(start + i);
        }
    }
    else if (fmt === 2) {
        const cnt = v.getUint16(classDef + 2);
        for (let i = 0; i < cnt; i++) {
            const r = classDef + 4 + i * 6;
            if (v.getUint16(r + 4) !== target)
                continue;
            const start = v.getUint16(r);
            const end = v.getUint16(r + 2);
            for (let g = start; g <= end; g++) {
                if (filter.has(g))
                    out.add(g);
            }
        }
    }
}
// HarfBuzz hb_ot_layout_lookup_collect_glyphs output collection for feature styles.
function collectGsubOutputGlyphs(header, lookups, out) {
    const v = header.view;
    const total = lookupCount(v, header.lookupList);
    const visited = new Uint8Array(total);
    const walk = (lookupIdx, depth) => {
        if (depth >= MAX_NESTING_DEPTH || lookupIdx >= total || visited[lookupIdx])
            return;
        visited[lookupIdx] = 1;
        const lookup = lookupOffset(v, header.lookupList, lookupIdx);
        const sc = subtableCount(v, lookup);
        for (let s = 0; s < sc; s++) {
            try {
                const { type, sub } = resolveSubtable(v, lookup, s, GSUB_EXTENSION);
                switch (type) {
                    case 1: {
                        const fmt = v.getUint16(sub);
                        if (fmt === 1) {
                            const cov = sub + v.getUint16(sub + 2);
                            const delta = v.getInt16(sub + 4);
                            forEachCoveredGlyph(v, cov, (g) => out.add((g + delta) & 0xffff));
                        }
                        else if (fmt === 2) {
                            const cnt = v.getUint16(sub + 4);
                            for (let i = 0; i < cnt; i++)
                                out.add(v.getUint16(sub + 6 + i * 2));
                        }
                        break;
                    }
                    case 2:
                    case 3: {
                        if (v.getUint16(sub) !== 1)
                            break;
                        const cnt = v.getUint16(sub + 4);
                        for (let i = 0; i < cnt; i++) {
                            const entry = sub + v.getUint16(sub + 6 + i * 2);
                            const n = v.getUint16(entry);
                            for (let k = 0; k < n; k++)
                                out.add(v.getUint16(entry + 2 + k * 2));
                        }
                        break;
                    }
                    case 4: {
                        if (v.getUint16(sub) !== 1)
                            break;
                        const cnt = v.getUint16(sub + 4);
                        for (let i = 0; i < cnt; i++) {
                            const lset = sub + v.getUint16(sub + 6 + i * 2);
                            const lcnt = v.getUint16(lset);
                            for (let l = 0; l < lcnt; l++) {
                                out.add(v.getUint16(lset + v.getUint16(lset + 2 + l * 2)));
                            }
                        }
                        break;
                    }
                    case 5:
                    case 6:
                        walkContextNestedLookups(v, sub, type === 6, (nested) => walk(nested, depth + 1));
                        break;
                    case 8: {
                        if (v.getUint16(sub) !== 1)
                            break;
                        let p = sub + 4;
                        p += 2 + v.getUint16(p) * 2;
                        p += 2 + v.getUint16(p) * 2;
                        const cnt = v.getUint16(p);
                        for (let i = 0; i < cnt; i++)
                            out.add(v.getUint16(p + 2 + i * 2));
                        break;
                    }
                }
            }
            catch (e) {
                if (!(e instanceof RangeError))
                    throw e;
            }
        }
    };
    for (let i = 0; i < lookups.length; i++)
        walk(lookups[i], 0);
}
// HarfBuzz hb_ot_layout_lookup_collect_glyphs input collection for GPOS lookups.
function collectGposInputGlyphs(header, lookups, out) {
    const v = header.view;
    const total = lookupCount(v, header.lookupList);
    const visited = new Uint8Array(total);
    const walk = (lookupIdx, depth) => {
        if (depth >= MAX_NESTING_DEPTH || lookupIdx >= total || visited[lookupIdx])
            return;
        visited[lookupIdx] = 1;
        const lookup = lookupOffset(v, header.lookupList, lookupIdx);
        const sc = subtableCount(v, lookup);
        for (let s = 0; s < sc; s++) {
            try {
                const { type, sub } = resolveSubtable(v, lookup, s, GPOS_EXTENSION);
                switch (type) {
                    case 1:
                    case 3: {
                        addCoverageToSet(v, sub + v.getUint16(sub + 2), out);
                        break;
                    }
                    case 2: {
                        const fmt = v.getUint16(sub);
                        addCoverageToSet(v, sub + v.getUint16(sub + 2), out);
                        if (fmt === 1) {
                            const vf1 = v.getUint16(sub + 4);
                            const vf2 = v.getUint16(sub + 6);
                            const pvrStride = 2 + valueRecordSize(vf1) + valueRecordSize(vf2);
                            const setCount = v.getUint16(sub + 8);
                            for (let p = 0; p < setCount; p++) {
                                const ps = sub + v.getUint16(sub + 10 + p * 2);
                                const pvc = v.getUint16(ps);
                                for (let k = 0; k < pvc; k++)
                                    out.add(v.getUint16(ps + 2 + k * pvrStride));
                            }
                        }
                        else if (fmt === 2) {
                            const cd2Rel = v.getUint16(sub + 10);
                            if (cd2Rel !== 0)
                                addClassDefGlyphsToSet(v, sub + cd2Rel, out);
                        }
                        break;
                    }
                    case 4:
                    case 5:
                    case 6: {
                        addCoverageToSet(v, sub + v.getUint16(sub + 2), out);
                        addCoverageToSet(v, sub + v.getUint16(sub + 4), out);
                        break;
                    }
                    case 7:
                    case 8: {
                        const fmt = v.getUint16(sub);
                        const chained = type === 8;
                        if (fmt === 1 || fmt === 2) {
                            addCoverageToSet(v, sub + v.getUint16(sub + 2), out);
                        }
                        else if (fmt === 3) {
                            let p = sub + 2;
                            if (chained)
                                p += 2 + v.getUint16(p) * 2;
                            const inCount = v.getUint16(p);
                            const inStart = p + (chained ? 2 : 4);
                            for (let k = 0; k < inCount; k++) {
                                addCoverageToSet(v, sub + v.getUint16(inStart + k * 2), out);
                            }
                        }
                        walkContextNestedLookups(v, sub, chained, (nested) => walk(nested, depth + 1));
                        break;
                    }
                }
            }
            catch (e) {
                if (!(e instanceof RangeError))
                    throw e;
            }
        }
    };
    for (let i = 0; i < lookups.length; i++)
        walk(lookups[i], 0);
}
function walkContextNestedLookups(v, sub, chained, fn) {
    const fmt = v.getUint16(sub);
    if (fmt === 1 || fmt === 2) {
        const rsAt = fmt === 1 ? 4 : chained ? 10 : 6;
        const rsCount = v.getUint16(sub + rsAt);
        for (let i = 0; i < rsCount; i++) {
            const setRel = v.getUint16(sub + rsAt + 2 + i * 2);
            if (setRel === 0)
                continue;
            const rset = sub + setRel;
            const rcnt = v.getUint16(rset);
            for (let r = 0; r < rcnt; r++) {
                const rule = rset + v.getUint16(rset + 2 + r * 2);
                let p = rule;
                if (chained)
                    p += 2 + v.getUint16(p) * 2;
                const inCount = v.getUint16(p);
                let substCount = chained ? 0 : v.getUint16(p + 2);
                p += (chained ? 2 : 4) + Math.max(0, inCount - 1) * 2;
                if (chained) {
                    p += 2 + v.getUint16(p) * 2;
                    substCount = v.getUint16(p);
                    p += 2;
                }
                for (let q = 0; q < substCount; q++)
                    fn(v.getUint16(p + q * 4 + 2));
            }
        }
    }
    else if (fmt === 3) {
        let p = sub + 2;
        if (chained)
            p += 2 + v.getUint16(p) * 2;
        const inCount = v.getUint16(p);
        let substCount = chained ? 0 : v.getUint16(p + 2);
        p += (chained ? 2 : 4) + inCount * 2;
        if (chained) {
            p += 2 + v.getUint16(p) * 2;
            substCount = v.getUint16(p);
            p += 2;
        }
        for (let q = 0; q < substCount; q++)
            fn(v.getUint16(p + q * 4 + 2));
    }
}
function getStyleShaperCoverage(face, gsub, gpos, styleIndex, style, gstyles, defaultScript, gsubGlyphs, gposGlyphs) {
    const script = SCRIPTS[style.scriptIndex];
    const otTags = buildOtScriptTags(script.hbTag, defaultScript);
    if (otTags.length === 0)
        return;
    const gsubLookups = collectLookups(gsub, otTags, style.feature);
    if (gsubLookups.length === 0)
        return;
    gsubGlyphs.clear();
    if (style.feature !== 0) {
        // Verify at least one nominal glyph from the blue chars substitutes cleanly.
        let found = false;
        for (let b = 0; b < script.blues.length && !found; b++) {
            const clusters = script.blues[b]?.clusters;
            if (!clusters)
                continue;
            for (let c = 0; c < clusters.length && !found; c++) {
                const cluster = clusters[c];
                if (!cluster)
                    continue;
                for (let j = 0; j < cluster.length; j++) {
                    const gid = face.glyphIndex(cluster[j]);
                    if (anyLookupWouldSubstitute(gsub, gsubLookups, gid)) {
                        found = true;
                        break;
                    }
                }
            }
        }
        if (!found)
            return;
        collectGsubOutputGlyphs(gsub, gsubLookups, gsubGlyphs);
        if (gpos) {
            gposGlyphs.clear();
            const gposLookups = collectLookups(gpos, otTags, style.feature);
            if (gposLookups.length > 0) {
                collectGposInputGlyphs(gpos, gposLookups, gposGlyphs);
                gsubGlyphs.subtract(gposGlyphs);
            }
        }
    }
    else {
        for (let i = 0; i < gstyles.length; i++) {
            if ((gstyles[i] & STYLE_MASK) === styleIndex)
                gsubGlyphs.add(i);
        }
        gsubSubstituteClosure(gsub, gsubLookups, gsubGlyphs);
    }
    gsubGlyphs.forEach((g) => {
        if (gstyles[g] === UNASSIGNED)
            gstyles[g] = styleIndex;
    });
}
export function computeStyleCoverage(face) {
    const n = face.numGlyphs;
    const gstyles = new Uint16Array(n);
    gstyles.fill(UNASSIGNED);
    const cmap = face.cmap;
    if (cmap.unicodeIndex < 0) {
        gstyles.fill(HANI_DFLT_STYLE);
        return gstyles;
    }
    const gsub = face.gsub;
    const gpos = face.gpos;
    const gsubGlyphs = gsub ? new GlyphBitset(n) : undefined;
    const gposGlyphs = gsub && gpos ? new GlyphBitset(n) : undefined;
    // Build sorted (codepoint, glyph) table once to replicate FT_Get_First/Next_Char fast.
    const cps = [];
    const gids = [];
    cmap.forEachUnicode((cp, g) => {
        cps.push(cp);
        gids.push(g);
    });
    const scanRangesFast = (ranges, onGlyph) => {
        for (let r = 0; r < ranges.length; r += 2) {
            const first = ranges[r];
            const last = ranges[r + 1];
            // Binary search first index with cps[idx] >= first.
            let lo = 0;
            let hi = cps.length;
            while (lo < hi) {
                const mid = (lo + hi) >>> 1;
                if (cps[mid] < first)
                    lo = mid + 1;
                else
                    hi = mid;
            }
            for (let i = lo; i < cps.length && cps[i] <= last; i++) {
                onGlyph(gids[i]);
            }
        }
    };
    // Pass 1: feature styles via HarfBuzz coverage; default styles via Unicode ranges.
    for (let ss = 0; ss < STYLES.length; ss++) {
        const style = STYLES[ss];
        if (!style)
            continue;
        const script = SCRIPTS[style.scriptIndex];
        if (!script)
            continue;
        if (style.feature === 0) {
            if (script.baseRanges.length === 0)
                continue;
            scanRangesFast(script.baseRanges, (g) => {
                if ((gstyles[g] & STYLE_MASK) === UNASSIGNED)
                    gstyles[g] = ss | HAS_CMAP_FLAG;
            });
            scanRangesFast(script.nonBaseRanges, (g) => {
                if ((gstyles[g] & STYLE_MASK) === ss) {
                    gstyles[g] = gstyles[g] | NON_BASE_FLAG;
                }
            });
        }
        else if (gsub && gsubGlyphs) {
            getStyleShaperCoverage(face, gsub, gpos, ss, style, gstyles, false, gsubGlyphs, gposGlyphs ?? gsubGlyphs);
        }
    }
    if (gsub && gsubGlyphs) {
        // Pass 2: GSUB substitute closure for each default style.
        for (let ss = 0; ss < STYLES.length; ss++) {
            const style = STYLES[ss];
            if (style && style.feature === 0) {
                getStyleShaperCoverage(face, gsub, gpos, ss, style, gstyles, false, gsubGlyphs, gposGlyphs ?? gsubGlyphs);
            }
        }
        // Pass 3: default script (latn + DFLT) reachable closure.
        const latnStyle = STYLES[LATN_DFLT_STYLE];
        if (latnStyle) {
            getStyleShaperCoverage(face, gsub, gpos, LATN_DFLT_STYLE, latnStyle, gstyles, true, gsubGlyphs, gposGlyphs ?? gsubGlyphs);
        }
    }
    // Pass 4: mark ASCII digits.
    for (let cp = 0x30; cp <= 0x39; cp++) {
        const g = face.glyphIndex(cp);
        if (g > 0 && g < n)
            gstyles[g] = gstyles[g] | DIGIT_FLAG;
    }
    // Pass 5: assign remaining glyphs (including unmapped non-cmap glyphs) to fallback (HANI).
    for (let i = 0; i < n; i++) {
        const cur = gstyles[i];
        if ((cur & STYLE_MASK) === UNASSIGNED) {
            gstyles[i] = (cur & ~STYLE_MASK) | HANI_DFLT_STYLE;
        }
    }
    return gstyles;
}
