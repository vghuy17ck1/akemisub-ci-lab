// Feature map: turns requested features into mask bits and ordered lookup stages.
// Ported from HarfRust harfrust/src/ot/map.rs (e55117d), after HarfBuzz hb-ot-map.cc.
import { defaultFeatureVariation, defaultLangSys, featureLookupCount, featureLookupIndex, featureSubstitution, findRecord, langSysFeatureCount, langSysFeatureIndex, langSysList, lookupCount, recordCount, recordOffset, recordTag, requiredFeatureIndex, } from '../layout.js';
import { tag } from '../tag.js';
export const GSUB = 0;
export const GPOS = 1;
export const F_NONE = 0x00;
/** Applies to all characters; no mask bits are allocated when the value is 1. */
export const F_GLOBAL = 0x01;
/** Has a fallback implementation, so it gets a mask bit even when the font lacks it. */
export const F_HAS_FALLBACK = 0x02;
/** Do not skip ZWNJ when matching context. */
export const F_MANUAL_ZWNJ = 0x04;
/** Do not skip ZWJ when matching input. */
export const F_MANUAL_ZWJ = 0x08;
export const F_MANUAL_JOINERS = F_MANUAL_ZWNJ | F_MANUAL_ZWJ;
export const F_GLOBAL_MANUAL_JOINERS = F_GLOBAL | F_MANUAL_JOINERS;
export const F_GLOBAL_HAS_FALLBACK = F_GLOBAL | F_HAS_FALLBACK;
/** If the LangSys lacks the feature, take it from the global feature list. */
export const F_GLOBAL_SEARCH = 0x10;
/** Pick a random alternate. */
export const F_RANDOM = 0x20;
/** Keep lookup application within a syllable. */
export const F_PER_SYLLABLE = 0x40;
export const MAX_FEATURE_BITS = 8;
export const MAX_FEATURE_VALUE = (1 << MAX_FEATURE_BITS) - 1;
const GLOBAL_BIT_SHIFT = 31;
const GLOBAL_BIT_MASK = 0x80000000;
// Mask bits 0-2 hold glyph flags; feature bits start after one spare bit.
const FIRST_FEATURE_BIT = 4;
const TAG_DFLT_SCRIPT = tag('DFLT');
const TAG_DFLT_LANG = tag('dflt');
const TAG_LATN = tag('latn');
const TAG_SPACES = tag('    ');
export class OtMap {
    foundScript;
    /** Chosen script tag per table, 0 when none. */
    chosenScript;
    globalMask;
    features;
    lookups;
    stages;
    constructor(foundScript, chosenScript, globalMask, features, lookups, stages) {
        this.foundScript = foundScript;
        this.chosenScript = chosenScript;
        this.globalMask = globalMask;
        this.features = features;
        this.lookups = lookups;
        this.stages = stages;
    }
    find(featureTag) {
        for (const f of this.features)
            if (f.tag === featureTag)
                return f;
        return undefined;
    }
    mask(featureTag) {
        return this.find(featureTag)?.mask ?? 0;
    }
    shift(featureTag) {
        return this.find(featureTag)?.shift ?? 0;
    }
    oneMask(featureTag) {
        return this.find(featureTag)?.oneMask ?? 0;
    }
    needsFallback(featureTag) {
        return this.find(featureTag)?.needsFallback ?? false;
    }
    /** Feature index in `table`, or -1. */
    featureIndex(table, featureTag) {
        return this.find(featureTag)?.index[table] ?? -1;
    }
    featureStage(table, featureTag) {
        return this.find(featureTag)?.stage[table] ?? -1;
    }
    stageStart(table, stage) {
        return stage === 0 ? 0 : this.stages[table][stage - 1].lastLookup;
    }
}
export class OtMapBuilder {
    /** Set by the planner when only built-in features are present. */
    isSimple = false;
    foundScript = [false, false];
    chosenScript = [0, 0];
    tables;
    // Script table offset per table, 0 when no script was selected.
    script = [0, 0];
    // LangSys offset per table, 0 when the script has no usable language system.
    langSys = [0, 0];
    currentStage = [0, 0];
    infos = [];
    stages = [[], []];
    constructor(gsub, gpos, scriptTags, languageTags) {
        this.tables = [gsub, gpos];
        for (let t = 0; t < 2; t++) {
            const header = this.tables[t];
            if (!header || header.scriptList === 0)
                continue;
            const view = header.view;
            const list = header.scriptList;
            let index = -1;
            let chosen = 0;
            let found = false;
            for (const s of scriptTags) {
                index = findRecord(view, list, s);
                if (index >= 0) {
                    chosen = s;
                    found = true;
                    break;
                }
            }
            if (index < 0) {
                // 'dflt' is a common typo for 'DFLT'; old fonts put everything under 'latn'.
                for (const s of [TAG_DFLT_SCRIPT, TAG_DFLT_LANG, TAG_LATN]) {
                    index = findRecord(view, list, s);
                    if (index >= 0) {
                        chosen = s;
                        break;
                    }
                }
            }
            if (index < 0)
                continue;
            this.chosenScript[t] = chosen;
            this.foundScript[t] = found;
            const script = recordOffset(view, list, index);
            this.script[t] = script;
            const langs = langSysList(script);
            let lang = -1;
            for (const l of languageTags) {
                lang = findRecord(view, langs, l);
                if (lang >= 0)
                    break;
            }
            if (lang < 0)
                lang = findRecord(view, langs, TAG_DFLT_LANG);
            // LangSys record offsets are relative to the script table, not to the record list.
            this.langSys[t] =
                lang >= 0 ? script + view.getUint16(langs + 6 + lang * 6) : defaultLangSys(view, script);
        }
    }
    /** True when either table's selected language system lists the feature. */
    hasFeature(featureTag) {
        for (let t = 0; t < 2; t++) {
            const header = this.tables[t];
            const sys = this.langSys[t];
            if (!header || sys === 0)
                continue;
            const n = langSysFeatureCount(header.view, sys);
            for (let i = 0; i < n; i++) {
                const index = langSysFeatureIndex(header.view, sys, i);
                if (this.featureTagAt(header, index) === featureTag)
                    return true;
            }
        }
        return false;
    }
    addFeature(featureTag, flags, value) {
        if (featureTag === 0)
            return;
        this.infos.push({
            tag: featureTag,
            seq: this.infos.length,
            maxValue: value,
            flags,
            defaultValue: flags & F_GLOBAL ? value : 0,
            stage: [this.currentStage[0], this.currentStage[1]],
        });
    }
    enableFeature(featureTag, flags, value) {
        this.addFeature(featureTag, flags | F_GLOBAL, value);
    }
    disableFeature(featureTag) {
        this.addFeature(featureTag, F_GLOBAL, 0);
    }
    addGsubPause(pause) {
        this.addPause(GSUB, pause);
    }
    addGposPause(pause) {
        this.addPause(GPOS, pause);
    }
    addPause(table, pause) {
        this.stages[table].push({ index: this.currentStage[table], pause });
        this.currentStage[table]++;
    }
    /** Tag of feature `index`, or -1 when out of range. */
    featureTagAt(header, index) {
        const list = header.featureList;
        return index < recordCount(header.view, list) ? recordTag(header.view, list, index) : -1;
    }
    compile() {
        const requiredIndex = [-1, -1];
        const requiredTag = [-1, -1];
        for (let t = 0; t < 2; t++) {
            const header = this.tables[t];
            const sys = this.langSys[t];
            if (!header || sys === 0)
                continue;
            const index = requiredFeatureIndex(header.view, sys);
            if (index === 0xffff)
                continue;
            const featureTag = this.featureTagAt(header, index);
            if (featureTag === -1)
                continue;
            requiredIndex[t] = index;
            requiredTag[t] = featureTag;
        }
        const features = [];
        const requiredStage = [0, 0];
        let globalMask = GLOBAL_BIT_MASK;
        let nextBit = FIRST_FEATURE_BIT;
        this.dedupInfos();
        const languageFeatures = this.findLanguageFeatures();
        for (let n = 0; n < this.infos.length; n++) {
            const info = this.infos[n];
            const globalOne = (info.flags & F_GLOBAL) !== 0 && info.maxValue === 1;
            const bitsNeeded = globalOne ? 0 : Math.min(MAX_FEATURE_BITS, 32 - Math.clz32(info.maxValue));
            if (info.maxValue === 0 || nextBit + bitsNeeded >= GLOBAL_BIT_SHIFT)
                continue;
            let found = false;
            const index = [-1, -1];
            for (let t = 0; t < 2; t++) {
                if (!this.tables[t])
                    continue;
                if (requiredTag[t] === info.tag)
                    requiredStage[t] = info.stage[t];
                const i = languageFeatures[n][t];
                if (i >= 0) {
                    index[t] = i;
                    found = true;
                }
            }
            if (!found && info.flags & F_GLOBAL_SEARCH) {
                for (let t = 0; t < 2; t++) {
                    const header = this.tables[t];
                    if (!header || header.featureList === 0)
                        continue;
                    const i = findRecord(header.view, header.featureList, info.tag);
                    if (i >= 0) {
                        index[t] = i;
                        found = true;
                    }
                }
            }
            if (!found && (info.flags & F_HAS_FALLBACK) === 0)
                continue;
            let shift = GLOBAL_BIT_SHIFT;
            let mask = GLOBAL_BIT_MASK;
            if (!globalOne) {
                shift = nextBit;
                mask = (1 << (nextBit + bitsNeeded)) - (1 << nextBit);
                nextBit += bitsNeeded;
                globalMask = (globalMask | ((info.defaultValue << shift) & mask)) >>> 0;
            }
            features.push({
                tag: info.tag,
                index,
                stage: [info.stage[0], info.stage[1]],
                shift,
                mask,
                oneMask: ((1 << shift) & mask) >>> 0,
                needsFallback: !found,
                autoZwnj: (info.flags & F_MANUAL_ZWNJ) === 0,
                autoZwj: (info.flags & F_MANUAL_ZWJ) === 0,
                random: (info.flags & F_RANDOM) !== 0,
                perSyllable: (info.flags & F_PER_SYLLABLE) !== 0,
            });
        }
        if (this.isSimple)
            features.sort((a, b) => a.tag - b.tag);
        this.addGsubPause();
        this.addGposPause();
        const lookups = [[], []];
        const stages = [[], []];
        for (let t = 0; t < 2; t++) {
            const header = this.tables[t];
            const collector = new LookupCollector(header ? lookupCount(header.view, header.lookupList) : 0);
            const variation = header
                ? defaultFeatureVariation(header.view, header.featureVariations)
                : -1;
            let stageIndex = 0;
            for (let stage = 0; stage < this.currentStage[t]; stage++) {
                if (header && requiredIndex[t] !== -1 && requiredStage[t] === stage) {
                    this.addLookups(collector, header, requiredIndex[t], variation, {
                        index: 0,
                        autoZwnj: true,
                        autoZwj: true,
                        random: false,
                        mask: GLOBAL_BIT_MASK,
                        perSyllable: false,
                        featureTag: TAG_SPACES,
                    });
                }
                if (header) {
                    for (const f of features) {
                        const featureIndex = f.index[t];
                        if (featureIndex < 0 || f.stage[t] !== stage)
                            continue;
                        this.addLookups(collector, header, featureIndex, variation, {
                            index: 0,
                            autoZwnj: f.autoZwnj,
                            autoZwj: f.autoZwj,
                            random: f.random,
                            mask: f.mask,
                            perSyllable: f.perSyllable,
                            featureTag: f.tag,
                        });
                    }
                }
                const lastLookup = collector.finishStage();
                const info = this.stages[t][stageIndex];
                if (info && info.index === stage) {
                    stages[t].push({ lastLookup, pause: info.pause });
                    stageIndex++;
                }
            }
            lookups[t] = collector.lookups;
        }
        return new OtMap([this.foundScript[0], this.foundScript[1]], [this.chosenScript[0], this.chosenScript[1]], globalMask >>> 0, features, lookups, stages);
    }
    /** Per feature info: the feature index in each table's language system, or -1. */
    findLanguageFeatures() {
        const out = this.infos.map(() => [-1, -1]);
        for (let t = 0; t < 2; t++) {
            const header = this.tables[t];
            const sys = this.langSys[t];
            if (!header || sys === 0)
                continue;
            const n = langSysFeatureCount(header.view, sys);
            for (let i = 0; i < n; i++) {
                const index = langSysFeatureIndex(header.view, sys, i);
                const featureTag = this.featureTagAt(header, index);
                if (featureTag === -1)
                    continue;
                for (let k = 0; k < this.infos.length; k++) {
                    const slot = out[k];
                    if (this.infos[k].tag === featureTag && slot[t] === -1)
                        slot[t] = index;
                }
            }
        }
        return out;
    }
    dedupInfos() {
        const infos = this.infos;
        if (infos.length === 0)
            return;
        // The built-in list has no repeated tags, so the simple case skips the sort.
        if (!this.isSimple)
            infos.sort((a, b) => a.tag - b.tag || a.seq - b.seq);
        let j = 0;
        for (let i = 1; i < infos.length; i++) {
            const cur = infos[i];
            const prev = infos[j];
            if (cur.tag !== prev.tag) {
                infos[++j] = cur;
                continue;
            }
            if (cur.flags & F_GLOBAL) {
                prev.flags |= F_GLOBAL;
                prev.maxValue = cur.maxValue;
                prev.defaultValue = cur.defaultValue;
            }
            else {
                if (prev.flags & F_GLOBAL)
                    prev.flags ^= F_GLOBAL;
                prev.maxValue = Math.max(prev.maxValue, cur.maxValue);
            }
            prev.flags |= cur.flags & F_HAS_FALLBACK;
            prev.stage[0] = Math.min(prev.stage[0], cur.stage[0]);
            prev.stage[1] = Math.min(prev.stage[1], cur.stage[1]);
        }
        infos.length = j + 1;
    }
    addLookups(collector, header, featureIndex, variation, template) {
        const view = header.view;
        const list = header.featureList;
        let feature = 0;
        if (variation >= 0)
            feature = featureSubstitution(view, header.featureVariations, variation, featureIndex);
        if (feature === 0) {
            if (featureIndex >= recordCount(view, list))
                return;
            feature = recordOffset(view, list, featureIndex);
        }
        const n = featureLookupCount(view, feature);
        for (let i = 0; i < n; i++)
            collector.add({ ...template, index: featureLookupIndex(view, feature, i) });
    }
}
/** Collects one table's lookups, merging repeats within a stage. */
class LookupCollector {
    lookups = [];
    stageStart = 0;
    // Per lookup index: position in `lookups` of its entry in the current stage, or -1.
    position;
    // Per lookup index: merged mask and joiner flags (bit 0 auto ZWNJ, bit 1 auto ZWJ).
    mask;
    joiners;
    constructor(count) {
        this.position = new Int32Array(count).fill(-1);
        this.mask = new Uint32Array(count);
        this.joiners = new Uint8Array(count);
    }
    add(lookup) {
        const i = lookup.index;
        if (i >= this.position.length)
            return;
        const at = this.position[i];
        const joiners = (lookup.autoZwnj ? 1 : 0) | (lookup.autoZwj ? 2 : 0);
        if (at >= this.stageStart) {
            // The entry that orders first is kept; mask and joiner flags are merged at stage end.
            if (lessThan(lookup, this.lookups[at]))
                this.lookups[at] = lookup;
            this.mask[i] = this.mask[i] | lookup.mask;
            this.joiners[i] = this.joiners[i] & joiners;
            return;
        }
        this.position[i] = this.lookups.length;
        this.mask[i] = lookup.mask;
        this.joiners[i] = joiners;
        this.lookups.push(lookup);
    }
    finishStage() {
        const stage = this.lookups.splice(this.stageStart);
        for (const l of stage) {
            l.mask = this.mask[l.index];
            l.autoZwnj = (this.joiners[l.index] & 1) !== 0;
            l.autoZwj = (this.joiners[l.index] & 2) !== 0;
        }
        stage.sort((a, b) => a.index - b.index);
        for (const l of stage)
            this.lookups.push(l);
        this.stageStart = this.lookups.length;
        return this.stageStart;
    }
}
// Field order of HarfRust's derived ordering for two entries with the same lookup index.
function lessThan(a, b) {
    if (a.autoZwnj !== b.autoZwnj)
        return !a.autoZwnj;
    if (a.autoZwj !== b.autoZwj)
        return !a.autoZwj;
    if (a.random !== b.random)
        return !a.random;
    if (a.mask !== b.mask)
        return a.mask >>> 0 < b.mask >>> 0;
    if (a.perSyllable !== b.perSyllable)
        return !a.perSyllable;
    return a.featureTag < b.featureTag;
}
