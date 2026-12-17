// Raw AAT access for the M06 engine: lookup tables and the morx, kerx, feat and trak headers.
// Lookup semantics follow read-fonts tables/aat.rs.
import { malformed } from './errors.js';
/**
 * Value for `glyph` in an AAT lookup table at `offset` (formats 0, 2, 4, 6, 8, 10), or -1.
 * `valueSize` is 2 or 4 bytes for formats 0 to 6; `end` bounds format 0.
 */
export function aatLookup(view, offset, end, glyph, valueSize = 2) {
    const format = view.getUint16(offset);
    switch (format) {
        case 0: {
            const p = offset + 2 + glyph * valueSize;
            return p + valueSize <= end ? readValue(view, p, valueSize) : -1;
        }
        case 2:
        case 4: {
            const unit = 4 + (format === 2 ? valueSize : 2);
            const n = view.getUint16(offset + 4);
            const base = offset + 12;
            // Last segment whose firstGlyph is at most glyph.
            let lo = 0;
            let hi = n - 1;
            let found = -1;
            while (lo <= hi) {
                const mid = (lo + hi) >>> 1;
                if (view.getUint16(base + mid * unit + 2) <= glyph) {
                    found = mid;
                    lo = mid + 1;
                }
                else {
                    hi = mid - 1;
                }
            }
            if (found < 0)
                return -1;
            const s = base + found * unit;
            const first = view.getUint16(s + 2);
            if (glyph > view.getUint16(s))
                return -1;
            if (format === 2)
                return readValue(view, s + 4, valueSize);
            return readValue(view, offset + view.getUint16(s + 4) + (glyph - first) * valueSize, valueSize);
        }
        case 6: {
            const unit = 2 + valueSize;
            const n = view.getUint16(offset + 4);
            const base = offset + 12;
            let lo = 0;
            let hi = n - 1;
            while (lo <= hi) {
                const mid = (lo + hi) >>> 1;
                const g = view.getUint16(base + mid * unit);
                if (g < glyph)
                    lo = mid + 1;
                else if (g > glyph)
                    hi = mid - 1;
                else
                    return readValue(view, base + mid * unit + 2, valueSize);
            }
            return -1;
        }
        case 8: {
            const i = glyph - view.getUint16(offset + 2);
            return i >= 0 && i < view.getUint16(offset + 4) ? view.getUint16(offset + 6 + i * 2) : -1;
        }
        case 10: {
            const unitSize = view.getUint16(offset + 2);
            const i = glyph - view.getUint16(offset + 4);
            if (i < 0 || i >= view.getUint16(offset + 6))
                return -1;
            const p = offset + 8 + i * unitSize;
            if (unitSize === 1)
                return view.getUint8(p);
            if (unitSize === 2)
                return view.getUint16(p);
            if (unitSize === 4)
                return view.getUint32(p);
            throw malformed('AAT', `bad lookup unit size ${unitSize}`);
        }
        default:
            throw malformed('AAT', `unknown lookup format ${format}`);
    }
}
function readValue(view, p, size) {
    return size === 4 ? view.getUint32(p) : view.getUint16(p);
}
export function readMorxChains(view, offset, length) {
    if (length < 8)
        throw malformed('morx', 'header is truncated');
    const version = view.getUint16(offset);
    if (version !== 2 && version !== 3)
        throw malformed('morx', `unsupported version ${version}`);
    const count = view.getUint32(offset + 4);
    const end = offset + length;
    const chains = [];
    let p = offset + 8;
    for (let i = 0; i < count; i++) {
        if (p + 16 > end)
            throw malformed('morx', 'chain is truncated');
        const chainLength = view.getUint32(p + 4);
        const featureCount = view.getUint32(p + 8);
        chains.push({
            offset: p,
            defaultFlags: view.getUint32(p),
            length: chainLength,
            featureCount,
            subtableCount: view.getUint32(p + 12),
            features: p + 16,
            firstSubtable: p + 16 + featureCount * 12,
        });
        if (chainLength < 16 || p + chainLength > end)
            throw malformed('morx', 'bad chain length');
        p += chainLength;
    }
    return chains;
}
/** Chains of the legacy mort table: 16-bit feature and subtable counts, 8-byte subtable headers. */
export function readMortChains(view, offset, length) {
    if (length < 8)
        throw malformed('mort', 'header is truncated');
    const count = view.getUint32(offset + 4);
    const end = offset + length;
    const chains = [];
    let p = offset + 8;
    for (let i = 0; i < count; i++) {
        if (p + 12 > end)
            throw malformed('mort', 'chain is truncated');
        const chainLength = view.getUint32(p + 4);
        const featureCount = view.getUint16(p + 8);
        chains.push({
            offset: p,
            defaultFlags: view.getUint32(p),
            length: chainLength,
            featureCount,
            subtableCount: view.getUint16(p + 10),
            features: p + 12,
            firstSubtable: p + 12 + featureCount * 12,
        });
        if (chainLength < 12 || p + chainLength > end)
            throw malformed('mort', 'bad chain length');
        p += chainLength;
    }
    return chains;
}
export function readMorxSubtables(view, chain) {
    const end = chain.offset + chain.length;
    const out = [];
    let p = chain.firstSubtable;
    for (let i = 0; i < chain.subtableCount; i++) {
        if (p + 12 > end)
            throw malformed('morx', 'subtable is truncated');
        const length = view.getUint32(p);
        const coverage = view.getUint32(p + 4);
        if (length < 12 || p + length > end)
            throw malformed('morx', 'bad subtable length');
        out.push({
            offset: p,
            length,
            coverage,
            type: coverage & 0xff,
            subFeatureFlags: view.getUint32(p + 8),
            body: p + 12,
        });
        p += length;
    }
    return out;
}
export function readKerxSubtables(view, offset, length) {
    if (length < 8)
        throw malformed('kerx', 'header is truncated');
    const version = view.getUint16(offset);
    if (version < 2 || version > 4)
        throw malformed('kerx', `unsupported version ${version}`);
    const count = view.getUint32(offset + 4);
    const end = offset + length;
    const out = [];
    let p = offset + 8;
    for (let i = 0; i < count; i++) {
        if (p + 12 > end)
            throw malformed('kerx', 'subtable is truncated');
        const size = view.getUint32(p);
        const coverage = view.getUint32(p + 4);
        if (size < 12 || p + size > end)
            throw malformed('kerx', 'bad subtable length');
        out.push({
            offset: p,
            length: size,
            coverage,
            format: coverage & 0xff,
            tupleCount: view.getUint32(p + 8),
            body: p + 12,
        });
        p += size;
    }
    return out;
}
export function readFeat(view, offset, length) {
    if (length < 12)
        throw malformed('feat', 'header is truncated');
    const count = view.getUint16(offset + 4);
    if (12 + count * 12 > length)
        throw malformed('feat', 'feature names are truncated');
    const out = [];
    for (let i = 0; i < count; i++) {
        const r = offset + 12 + i * 12;
        const settingCount = view.getUint16(r + 2);
        const settings = offset + view.getUint32(r + 4);
        if (settings + settingCount * 4 > offset + length)
            throw malformed('feat', 'settings are truncated');
        out.push({
            type: view.getUint16(r),
            settingCount,
            settings,
            flags: view.getUint16(r + 8),
            nameIndex: view.getInt16(r + 10),
        });
    }
    return out;
}
export function readTrak(view, offset, length) {
    if (length < 12)
        throw malformed('trak', 'header is truncated');
    if (view.getUint32(offset) !== 0x00010000 || view.getUint16(offset + 4) !== 0) {
        throw malformed('trak', 'unsupported version or format');
    }
    const data = (rel) => {
        if (rel === 0)
            return undefined;
        const p = offset + rel;
        if (p + 8 > offset + length)
            throw malformed('trak', 'track data is truncated');
        return {
            base: offset,
            trackCount: view.getUint16(p),
            sizeCount: view.getUint16(p + 2),
            sizes: offset + view.getUint32(p + 4),
            tracks: p + 8,
        };
    };
    return {
        horizontal: data(view.getUint16(offset + 6)),
        vertical: data(view.getUint16(offset + 8)),
    };
}
