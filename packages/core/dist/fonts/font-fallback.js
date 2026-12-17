import { AkemiSubError } from '../errors/akemisub-error.js';
import { faceLanguage, knownFontClass, languageId, languageName, } from './font-language.js';
import { SCRIPT_NAMES, scriptOf } from './font-script.js';
import { attributesSimilarity, matchesFamilyName } from './font-selector.js';
// Weights and slants above this bit count are not cached, they only come from odd \b and \i values.
const KEY_LIMIT = 0x1000;
const CLASS_IDS = [
    undefined,
    'sans',
    'serif',
    'mono',
    'script',
    'decorative',
];
/** Checks fallback list entries and returns them as entries. Throws `invalid-argument`. */
export function parseFallbackEntries(input) {
    if (!Array.isArray(input)) {
        throw new AkemiSubError('invalid-argument', 'fallbackFamilies must be an array');
    }
    return input.map((item, i) => {
        const entry = typeof item === 'string' ? { family: item } : item;
        const at = `fallbackFamilies[${i}]`;
        if (typeof entry !== 'object' || entry === null) {
            throw new AkemiSubError('invalid-argument', `${at} must be a string or an object`);
        }
        if (typeof entry.family !== 'string' || entry.family === '') {
            throw new AkemiSubError('invalid-argument', `${at}.family must be a non-empty string`, {
                details: { family: entry.family },
            });
        }
        if (entry.lang !== undefined &&
            !(typeof entry.lang === 'string' && /^[a-z]{2,3}$/i.test(entry.lang))) {
            throw new AkemiSubError('invalid-argument', `${at}.lang must be a language subtag like 'ja'`, {
                details: { lang: entry.lang },
            });
        }
        if (entry.scripts !== undefined) {
            const bad = Array.isArray(entry.scripts)
                ? entry.scripts.find((s) => !SCRIPT_NAMES.includes(s))
                : entry.scripts;
            if (bad !== undefined) {
                throw new AkemiSubError('invalid-argument', `${at}.scripts has an unknown script`, {
                    details: { script: bad, known: SCRIPT_NAMES },
                });
            }
        }
        return {
            family: entry.family,
            ...(entry.lang !== undefined && { lang: entry.lang.toLowerCase() }),
            ...(entry.scripts !== undefined && { scripts: [...entry.scripts] }),
        };
    });
}
export class FallbackChain {
    entries = [];
    host;
    searchLoaded;
    cache = new Map();
    requestedClasses = new Map();
    languages = new WeakMap();
    constructor(host, searchLoaded) {
        this.host = host;
        this.searchLoaded = searchLoaded;
    }
    setFamilies(entries) {
        this.entries = entries;
        this.clear();
    }
    clear() {
        this.cache.clear();
        this.requestedClasses.clear();
    }
    /**
     * The family to try for `codepoint`, or undefined when nothing has it. `family` is the requested
     * family, whose class guides the ranking. `language` is the event language, if it has one.
     */
    find(family, codepoint, bold, italic, language) {
        const wanted = this.requestedClass(family);
        const lang = languageId(language);
        const cacheable = bold >= 0 && bold < KEY_LIMIT && italic >= 0 && italic < KEY_LIMIT;
        const key = codepoint +
            0x200000 * (bold + KEY_LIMIT * (italic + KEY_LIMIT * (CLASS_IDS.indexOf(wanted) + 8 * lang)));
        if (cacheable) {
            const kept = this.cache.get(key);
            if (kept !== undefined)
                return kept ?? undefined;
        }
        const request = { codepoint, bold, italic, wanted, language: languageName(lang) };
        const found = this.fromList(request) ?? this.fromLoaded(request) ?? this.fromCatalog(request);
        // Local fonts from the Local Font Access API are only found by name, so the chain has no step for them.
        // A missing result is only kept once nothing is loading that could change it.
        if (cacheable && (found || this.host.settled()))
            this.cache.set(key, found ?? null);
        return found;
    }
    // The class of the requested family: its loaded face, else the table of common names.
    requestedClass(family) {
        if (this.requestedClasses.has(family))
            return this.requestedClasses.get(family);
        let found;
        for (const record of this.host.records()) {
            if (record.fontClass && matchesFamilyName(record, family)) {
                found = record.fontClass;
                break;
            }
        }
        found ??= knownFontClass(family);
        this.requestedClasses.set(family, found);
        return found;
    }
    fromList(request) {
        const script = scriptOf(request.codepoint)?.name;
        const usable = this.entries.filter((e) => !e.scripts || (script !== undefined && e.scripts.includes(script)));
        const matching = request.language ? usable.filter((e) => e.lang === request.language) : [];
        const rest = usable.filter((e) => !matching.includes(e));
        const records = this.host.records();
        for (const { family } of [...matching, ...rest]) {
            this.host.registerName(family);
            for (const record of records) {
                if (matchesFamilyName(record, family) && record.coverage.hasGlyph(request.codepoint)) {
                    return { family, match: 'fallback-list' };
                }
            }
        }
        return undefined;
    }
    // Like fontconfig for desktop libass: any face that has the glyph, the best ranked first.
    fromLoaded(request) {
        if (!this.searchLoaded)
            return undefined;
        const faces = this.host.records().filter((r) => r.source.origin !== 'catalog');
        const family = this.best(faces, request)?.families[0];
        return family === undefined ? undefined : { family, match: 'loaded-face' };
    }
    fromCatalog(request) {
        const family = this.best(this.host.catalogFaces(request.codepoint), request)?.families[0];
        return family === undefined ? undefined : { family, match: 'fallback' };
    }
    // Lowest rank wins and the face listed first keeps a tie, so load order is the last criterion.
    best(faces, request) {
        const script = scriptOf(request.codepoint);
        let best;
        let bestRank = Number.POSITIVE_INFINITY;
        for (const face of faces) {
            if (!face.coverage.hasGlyph(request.codepoint))
                continue;
            const missing = script ? script.probes.filter((p) => !face.coverage.hasGlyph(p)).length : 0;
            // script or decorative (0 or 1), language (0 to 2), text class (0 to 2), missing probes
            // (0 to 15), style score (0 to 4095)
            const rank = (((showyRank(request.wanted, face.fontClass) * 4 + this.languageRank(request, face)) * 4 +
                classRank(request.wanted, face.fontClass)) *
                16 +
                Math.min(missing, 15)) *
                4096 +
                Math.min(attributesSimilarity(face, request.bold, request.italic), 4095);
            if (rank < bestRank) {
                best = face;
                bestRank = rank;
            }
        }
        return best;
    }
    languageRank(request, face) {
        if (!request.language)
            return 0;
        if (!this.languages.has(face)) {
            this.languages.set(face, faceLanguage(face.families, face.codePages));
        }
        const made = this.languages.get(face);
        if (made === undefined)
            return 1;
        return made === request.language ? 0 : 2;
    }
}
// A script or decorative face never beats a text face, unless the request is script or decorative.
function showyRank(wanted, face) {
    const isShowy = (c) => c === 'script' || c === 'decorative';
    return isShowy(face) && !isShowy(wanted) ? 1 : 0;
}
function classRank(wanted, face) {
    if (wanted === undefined || face === wanted)
        return 0;
    return face === undefined ? 1 : 2;
}
