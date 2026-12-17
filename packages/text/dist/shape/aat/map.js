import { tag } from '../../tag.js';
import { FEATURE_GLOBAL_END } from '../plan.js';
const TYPE_LETTER_CASE = 3;
const TYPE_CHARACTER_ALTERNATIVES = 17;
const TYPE_LOWER_CASE = 37;
const TYPE_LANGUAGE_TAG = 39;
const SELECTOR_SMALL_CAPS = 3;
const SELECTOR_LOWER_CASE_SMALL_CAPS = 1;
const TAG_AALT = tag('aalt');
// OpenType feature tag, AAT feature type, selector to enable, selector to disable. Table data
// courtesy of Apple, as in HarfBuzz hb-aat-layout.cc.
const FEATURE_MAPPINGS = [
    ['afrc', 11, 1, 0],
    ['c2pc', 38, 2, 0],
    ['c2sc', 38, 1, 0],
    ['calt', 36, 0, 1],
    ['case', 33, 0, 1],
    ['clig', 1, 18, 19],
    ['cpsp', 33, 2, 3],
    ['cswh', 36, 4, 5],
    ['dlig', 1, 4, 5],
    ['expt', 20, 10, 16],
    ['frac', 11, 2, 0],
    ['fwid', 22, 1, 7],
    ['halt', 22, 6, 7],
    ['hist', 40, 0, 1],
    ['hkna', 34, 0, 1],
    ['hlig', 1, 20, 21],
    ['hngl', 23, 1, 0],
    ['hojo', 20, 12, 16],
    ['hwid', 22, 2, 7],
    ['ital', 32, 2, 3],
    ['jp04', 20, 11, 16],
    ['jp78', 20, 2, 16],
    ['jp83', 20, 3, 16],
    ['jp90', 20, 4, 16],
    ['liga', 1, 2, 3],
    ['lnum', 21, 1, 2],
    ['mgrk', 15, 10, 11],
    ['nlck', 20, 13, 16],
    ['onum', 21, 0, 2],
    ['ordn', 10, 3, 0],
    ['palt', 22, 5, 7],
    ['pcap', 37, 2, 0],
    ['pkna', 22, 0, 7],
    ['pnum', 6, 1, 4],
    ['pwid', 22, 0, 7],
    ['qwid', 22, 4, 7],
    ['rlig', 1, 0, 1],
    ['ruby', 28, 2, 3],
    ['sinf', 10, 4, 0],
    ['smcp', 37, 1, 0],
    ['smpl', 20, 1, 16],
    ['ss01', 35, 2, 3],
    ['ss02', 35, 4, 5],
    ['ss03', 35, 6, 7],
    ['ss04', 35, 8, 9],
    ['ss05', 35, 10, 11],
    ['ss06', 35, 12, 13],
    ['ss07', 35, 14, 15],
    ['ss08', 35, 16, 17],
    ['ss09', 35, 18, 19],
    ['ss10', 35, 20, 21],
    ['ss11', 35, 22, 23],
    ['ss12', 35, 24, 25],
    ['ss13', 35, 26, 27],
    ['ss14', 35, 28, 29],
    ['ss15', 35, 30, 31],
    ['ss16', 35, 32, 33],
    ['ss17', 35, 34, 35],
    ['ss18', 35, 36, 37],
    ['ss19', 35, 38, 39],
    ['ss20', 35, 40, 41],
    ['subs', 10, 2, 0],
    ['sups', 10, 1, 0],
    ['swsh', 36, 2, 3],
    ['titl', 19, 4, 0],
    ['tnam', 20, 14, 16],
    ['tnum', 6, 0, 4],
    ['trad', 20, 0, 16],
    ['twid', 22, 3, 7],
    ['unic', 3, 14, 15],
    ['valt', 22, 5, 7],
    ['vert', 4, 0, 1],
    ['vhal', 22, 6, 7],
    ['vkna', 34, 2, 3],
    ['vpal', 22, 5, 7],
    ['vrt2', 4, 0, 1],
    ['vrtr', 4, 2, 3],
    ['zero', 14, 4, 5],
];
function findFeat(feat, type) {
    for (const f of feat)
        if (f.type === type)
            return f;
    return undefined;
}
function compareInfo(a, b) {
    if (a.type !== b.type)
        return a.type - b.type;
    // Nonexclusive selectors come in on/off pairs, so the low bit does not tell them apart.
    if (!a.exclusive && (a.setting & ~1) !== (b.setting & ~1))
        return a.setting - b.setting;
    return 0;
}
/** Adds a user feature as hb_aat_map_builder_t::add_feature. */
function addFeature(font, feature, out) {
    const feat = font.feat;
    if (feat.length === 0)
        return;
    if (feature.tag === TAG_AALT) {
        const alternatives = findFeat(feat, TYPE_CHARACTER_ALTERNATIVES);
        if (!alternatives || alternatives.settingCount === 0)
            return;
        // Selectors are 16-bit; no chain can match a larger value.
        if (feature.value > 0xffff)
            return;
        const info = { type: TYPE_CHARACTER_ALTERNATIVES, setting: feature.value, exclusive: true };
        out.push([info, feature.start, feature.end]);
    }
    let mapping;
    for (const m of FEATURE_MAPPINGS)
        if (tag(m[0]) === feature.tag) {
            mapping = m;
            break;
        }
    if (!mapping)
        return;
    const [, type, enable, disable] = mapping;
    let name = findFeat(feat, type);
    // Chain flags fall back to the deprecated small caps selector (harfbuzz#2307).
    if ((!name || name.settingCount === 0) && type === TYPE_LOWER_CASE)
        if (enable === SELECTOR_LOWER_CASE_SMALL_CAPS)
            name = findFeat(feat, TYPE_LETTER_CASE);
    if (!name || name.settingCount === 0)
        return;
    const info = {
        type,
        setting: feature.value !== 0 ? enable : disable,
        exclusive: (name.flags & 0x8000) !== 0,
    };
    out.push([info, feature.start, feature.end]);
}
/** True when ltag entry `setting - 1` names a prefix of `language` (lang_matches). */
function languageMatches(font, language, setting) {
    const ltag = font.ltag;
    if (setting === 0 || language === '' || ltag < 0)
        return false;
    const view = font.view;
    const index = setting - 1;
    if (index >= view.getUint32(ltag + 8))
        return false;
    const range = ltag + 12 + index * 4;
    const start = ltag + view.getUint16(range);
    const length = view.getUint16(range + 2);
    if (length === 0 || length > language.length)
        return false;
    let spec = '';
    for (let i = 0; i < length; i++)
        spec += String.fromCharCode(view.getUint8(start + i));
    spec = spec.toLowerCase();
    return language.startsWith(spec) && (language.length === length || language[length] === '-');
}
/** Chain::compile_flags: each chain's flags for one range with these features active. */
function compileFlags(font, language, current, first, last, map) {
    const chains = font.morx ?? [];
    const view = font.view;
    const has = (type, setting) => {
        for (const f of current)
            if (f.type === type && f.setting === setting)
                return true;
        return false;
    };
    for (let c = 0; c < chains.length; c++) {
        const chain = chains[c];
        if (!chain)
            continue;
        let flags = chain.defaultFlags;
        for (let i = 0; i < chain.featureCount; i++) {
            const p = chain.features + i * 12;
            const type = view.getUint16(p);
            const setting = view.getUint16(p + 2);
            const enableFlags = view.getUint32(p + 4);
            const disableFlags = view.getUint32(p + 8);
            // The deprecated small caps selector (harfbuzz#1342).
            if (has(type, setting) ||
                (type === TYPE_LETTER_CASE &&
                    setting === SELECTOR_SMALL_CAPS &&
                    has(TYPE_LOWER_CASE, SELECTOR_LOWER_CASE_SMALL_CAPS)) ||
                (type === TYPE_LANGUAGE_TAG && languageMatches(font, language, setting))) {
                flags = ((flags & disableFlags) | enableFlags) >>> 0;
            }
        }
        let ranges = map[c];
        if (!ranges) {
            ranges = [];
            map[c] = ranges;
        }
        ranges.push({ flags, clusterFirst: first, clusterLast: last });
    }
}
/** Compiles the chain flags for `features` (hb_aat_map_builder_t::compile). */
export function compileAatMap(font, language, features) {
    const ranges = [];
    for (const f of features)
        addFeature(font, f, ranges);
    const events = [];
    for (const [feature, start, end] of ranges) {
        if (start === end)
            continue;
        events.push({ index: start, start: true, seq: events.length, feature });
        events.push({ index: end, start: false, seq: events.length, feature });
    }
    events.sort((a, b) => a.index !== b.index
        ? a.index - b.index
        : a.start !== b.start
            ? Number(a.start) - Number(b.start)
            : a.seq - b.seq);
    events.push({
        index: 0xffffffff,
        start: false,
        seq: events.length,
        feature: { type: 0, setting: 0, exclusive: false },
    });
    const map = [];
    const active = [];
    let lastIndex = 0;
    for (const event of events) {
        if (event.index !== lastIndex) {
            const current = active.slice().sort(compareInfo);
            // Merge duplicates, keeping the first of each.
            let j = 0;
            for (let i = 1; i < current.length; i++) {
                const fi = current[i];
                const fj = current[j];
                if (fi.type !== fj.type || (!fi.exclusive && (fi.setting & ~1) !== (fj.setting & ~1)))
                    current[++j] = fi;
            }
            current.length = Math.min(current.length, j + 1);
            compileFlags(font, language, current, lastIndex, event.index - 1, map);
            lastIndex = event.index;
        }
        if (event.start) {
            active.push(event.feature);
        }
        else {
            const f = event.feature;
            const i = active.findIndex((a) => a.type === f.type && a.setting === f.setting && a.exclusive === f.exclusive);
            if (i >= 0)
                active.splice(i, 1);
        }
    }
    for (const chainRanges of map) {
        const last = chainRanges.length - 1;
        const r = chainRanges[last];
        if (r)
            chainRanges[last] = { ...r, clusterLast: FEATURE_GLOBAL_END };
    }
    return map;
}
