import { createHash } from 'node:crypto';
import { FONT_COVERAGE_FORMAT } from '@akemisub/core';
const DEFAULT_MAX_SHARD_BYTES = 64 * 1024;
const BUCKET_ORDER = [
    'latin',
    'european',
    'semitic',
    'indic',
    'cjk',
    'hangul',
    'other',
];
const SHARD_HEADER_BYTES = JSON.stringify({
    format: FONT_COVERAGE_FORMAT,
    version: 1,
    faces: {},
}).length;
// Content-hashed so a CDN can cache shards as immutable files.
export function coverageShardPath(shard) {
    const hash = createHash('sha256').update(JSON.stringify(shard)).digest('hex');
    return `coverage/${hash.slice(0, 16)}.json`;
}
export function classifyCoverageBucket(ranges) {
    let latinExt = 0;
    let european = 0;
    let semitic = 0;
    let indic = 0;
    let cjk = 0;
    let hangul = 0;
    let other = 0;
    let end = 0;
    for (let i = 0; i + 1 < ranges.length; i += 2) {
        const start = end + ranges[i];
        const len = ranges[i + 1];
        end = start + len;
        if (end <= 0x80)
            continue;
        const mid = start + (len >>> 1);
        if ((mid >= 0x80 && mid < 0x370) ||
            (mid >= 0x1d00 && mid < 0x1f00) ||
            (mid >= 0x2c60 && mid < 0x2c80) ||
            (mid >= 0xa720 && mid < 0xa800)) {
            latinExt += len;
        }
        else if ((mid >= 0x370 && mid < 0x590) ||
            (mid >= 0x10a0 && mid < 0x1100) ||
            (mid >= 0x1c80 && mid < 0x1cd0) ||
            (mid >= 0x1f00 && mid < 0x2000)) {
            european += len;
        }
        else if ((mid >= 0x590 && mid < 0x900) ||
            (mid >= 0xfb1d && mid < 0xfe00) ||
            (mid >= 0xfe70 && mid < 0xff00)) {
            semitic += len;
        }
        else if ((mid >= 0x900 && mid < 0x10a0) ||
            (mid >= 0x1700 && mid < 0x1c80) ||
            (mid >= 0xa800 && mid < 0xac00) ||
            (mid >= 0x11000 && mid < 0x12000)) {
            indic += len;
        }
        else if ((mid >= 0x1100 && mid < 0x1200) ||
            (mid >= 0x3130 && mid < 0x3190) ||
            (mid >= 0xa960 && mid < 0xa980) ||
            (mid >= 0xac00 && mid < 0xd7b0)) {
            hangul += len;
        }
        else if ((mid >= 0x2e80 && mid < 0x3130) ||
            (mid >= 0x3190 && mid < 0xa4d0) ||
            (mid >= 0xf900 && mid < 0xfb00) ||
            (mid >= 0xfe30 && mid < 0xfe50) ||
            (mid >= 0x20000 && mid < 0x40000)) {
            cjk += len;
        }
        else {
            other += len;
        }
    }
    let best = 'latin';
    let bestCount = latinExt;
    const check = (bucket, count) => {
        if (count > bestCount) {
            best = bucket;
            bestCount = count;
        }
    };
    check('european', european);
    check('semitic', semitic);
    check('indic', indic);
    check('cjk', cjk);
    check('hangul', hangul);
    check('other', other);
    return best;
}
export function shardCoverage(items, maxShardBytes = DEFAULT_MAX_SHARD_BYTES) {
    if (items.length === 0) {
        return { faces: [], shardPaths: [], shards: new Map() };
    }
    const grouped = new Map();
    for (const bucket of BUCKET_ORDER)
        grouped.set(bucket, []);
    for (let id = 0; id < items.length; id++) {
        const bucket = classifyCoverageBucket(items[id].coverageRanges);
        grouped.get(bucket).push(id);
    }
    const shards = new Map();
    const shardPaths = [];
    const faceShard = new Int32Array(items.length);
    for (const bucket of BUCKET_ORDER) {
        const ids = grouped.get(bucket);
        if (ids.length === 0)
            continue;
        const buckets = [];
        let currentIds = [];
        let currentFaces = {};
        let currentBytes = SHARD_HEADER_BYTES;
        for (const id of ids) {
            const ranges = items[id].coverageRanges;
            const key = String(id);
            const entryBytes = key.length + 4 + JSON.stringify(ranges).length;
            if (currentIds.length > 0 && currentBytes + entryBytes > maxShardBytes) {
                buckets.push({ ids: currentIds, faces: currentFaces });
                currentIds = [];
                currentFaces = {};
                currentBytes = SHARD_HEADER_BYTES;
            }
            currentIds.push(id);
            currentFaces[key] = ranges;
            currentBytes += entryBytes;
        }
        if (currentIds.length > 0) {
            buckets.push({ ids: currentIds, faces: currentFaces });
        }
        for (const part of buckets) {
            const shard = {
                format: FONT_COVERAGE_FORMAT,
                version: 1,
                faces: part.faces,
            };
            const shardPath = coverageShardPath(shard);
            const shardIndex = shardPaths.length;
            shardPaths.push(shardPath);
            shards.set(shardPath, shard);
            for (const id of part.ids)
                faceShard[id] = shardIndex;
        }
    }
    const faces = items.map((item, id) => ({
        ...item.face,
        coverage: faceShard[id],
    }));
    return { faces, shardPaths, shards };
}
