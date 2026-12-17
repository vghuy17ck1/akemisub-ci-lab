import { AkemiSubError } from '../errors/akemisub-error.js';
export const FONT_INDEX_FORMAT = 'akemisub-font-index';
export const FONT_COVERAGE_FORMAT = 'akemisub-font-coverage';
export const FONT_INDEX_VERSION = 2;
const FONT_CLASSES = ['sans', 'serif', 'mono', 'script', 'decorative'];
function invalid(what, message) {
    return new AkemiSubError('font-index-invalid', `${what}: ${message}`);
}
function isStringArray(v) {
    return Array.isArray(v) && v.every((s) => typeof s === 'string');
}
/** Checks a parsed index file. Throws `font-index-invalid` naming the first bad field. */
export function parseFontIndex(json, source) {
    const index = json;
    if (typeof index !== 'object' || index === null)
        throw invalid(source, 'not a JSON object');
    if (index.format !== FONT_INDEX_FORMAT)
        throw invalid(source, `format is not ${FONT_INDEX_FORMAT}`);
    if (index.version !== 1 && index.version !== FONT_INDEX_VERSION)
        throw invalid(source, `unsupported version ${String(index.version)}`);
    if (!Array.isArray(index.faces))
        throw invalid(source, 'faces is not an array');
    if (!isStringArray(index.coverageShards))
        throw invalid(source, 'coverageShards is not a string array');
    const shards = index.coverageShards.length;
    index.faces.forEach((f, i) => {
        const at = `${source} faces[${i}]`;
        if (typeof f.url !== 'string' || f.url === '')
            throw invalid(at, 'url');
        if (!Number.isInteger(f.size) || f.size < 0)
            throw invalid(at, 'size');
        if (typeof f.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(f.sha256))
            throw invalid(at, 'sha256');
        if (!['ttf', 'otf', 'ttc', 'woff', 'woff2'].includes(f.format))
            throw invalid(at, 'format');
        if (!Number.isInteger(f.faceIndex) || f.faceIndex < 0)
            throw invalid(at, 'faceIndex');
        if (!isStringArray(f.families) || f.families.length === 0)
            throw invalid(at, 'families');
        if (!isStringArray(f.fullNames))
            throw invalid(at, 'fullNames');
        if (f.postScriptName !== null && typeof f.postScriptName !== 'string') {
            throw invalid(at, 'postScriptName');
        }
        if (typeof f.isPostScript !== 'boolean')
            throw invalid(at, 'isPostScript');
        if (!Number.isInteger(f.weight))
            throw invalid(at, 'weight');
        if (f.fontClass !== undefined && !FONT_CLASSES.includes(f.fontClass))
            throw invalid(at, 'fontClass');
        if (f.codePages !== undefined && !(Number.isInteger(f.codePages) && f.codePages >= 0))
            throw invalid(at, 'codePages');
        if (typeof f.italic !== 'boolean' || typeof f.bold !== 'boolean')
            throw invalid(at, 'italic or bold');
        if (!Number.isInteger(f.coverage) ||
            f.coverage < 0 ||
            f.coverage >= shards) {
            throw invalid(at, 'coverage');
        }
    });
    return index;
}
/** Checks a parsed coverage shard. */
export function parseCoverageShard(json, source) {
    const shard = json;
    if (typeof shard !== 'object' || shard === null)
        throw invalid(source, 'not a JSON object');
    if (shard.format !== FONT_COVERAGE_FORMAT)
        throw invalid(source, `format is not ${FONT_COVERAGE_FORMAT}`);
    if (shard.version !== 1)
        throw invalid(source, `unsupported version ${String(shard.version)}`);
    if (typeof shard.faces !== 'object' || shard.faces === null)
        throw invalid(source, 'faces');
    for (const [face, ranges] of Object.entries(shard.faces)) {
        if (!Array.isArray(ranges) || ranges.length % 2 !== 0 || !ranges.every(Number.isInteger)) {
            throw invalid(source, `faces[${face}] ranges`);
        }
    }
    return shard;
}
/** Sorted code point ranges from a shard entry: starts and ends (exclusive) interleaved. */
export function decodeCoverageRanges(ranges) {
    const out = new Uint32Array(ranges.length);
    let end = 0;
    for (let i = 0; i < ranges.length; i += 2) {
        const start = end + ranges[i];
        end = start + ranges[i + 1];
        out[i] = start;
        out[i + 1] = end;
    }
    return out;
}
/** Inverse of decodeCoverageRanges, for index builders. Code points must be sorted and unique. */
export function encodeCoverageRanges(codepoints) {
    const out = [];
    let start = -1;
    let prev = -1;
    let end = 0;
    for (const c of codepoints) {
        if (c === prev + 1 && start >= 0) {
            prev = c;
            continue;
        }
        if (start >= 0) {
            out.push(start - end, prev + 1 - start);
            end = prev + 1;
        }
        start = c;
        prev = c;
    }
    if (start >= 0)
        out.push(start - end, prev + 1 - start);
    return out;
}
/** Binary search in decoded ranges. */
export function rangesContain(ranges, codepoint) {
    let lo = 0;
    let hi = (ranges.length >> 1) - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (codepoint < ranges[mid * 2])
            hi = mid - 1;
        else if (codepoint >= ranges[mid * 2 + 1])
            lo = mid + 1;
        else
            return true;
    }
    return false;
}
