// Classic kern table, OpenType (version 0) and Apple (version 1) headers, as read-fonts reads it.
// Pair values come from formats 0, 2 and 3; format 1 is listed for the AAT engine.
import { malformed } from './errors.js';
export function readKern(view, offset, length) {
    if (length < 4)
        throw malformed('kern', 'header is truncated');
    const end = offset + length;
    const out = [];
    if (view.getUint16(offset) === 0) {
        const count = view.getUint16(offset + 2);
        let p = offset + 4;
        for (let i = 0; i < count && p + 6 <= end; i++) {
            // The last OpenType subtable runs to the end of the table: fonts overflow its 16-bit length.
            const size = i === count - 1 ? end - p : view.getUint16(p + 2);
            if (size === 0)
                break;
            const coverage = view.getUint16(p + 4);
            out.push({
                offset: p,
                length: size,
                format: coverage >> 8,
                horizontal: (coverage & 1) !== 0,
                crossStream: (coverage & 4) !== 0,
                coverage,
                body: p + 6,
            });
            p += size;
        }
        return out;
    }
    if (view.getUint32(offset) !== 0x00010000 || length < 8)
        throw malformed('kern', 'unsupported version');
    const count = view.getUint32(offset + 4);
    let p = offset + 8;
    for (let i = 0; i < count && p + 8 <= end; i++) {
        const size = view.getUint32(p);
        if (size === 0)
            break;
        const coverage = view.getUint16(p + 4);
        out.push({
            offset: p,
            length: Math.min(size, end - p),
            format: coverage & 0xff,
            horizontal: (coverage & 0x8000) === 0,
            crossStream: (coverage & 0x4000) !== 0,
            coverage,
            body: p + 8,
        });
        p += size;
    }
    return out;
}
/** Kerning value for a glyph pair in a format 0, 2 or 3 subtable; 0 when absent. */
export function kernPairValue(view, sub, left, right) {
    const end = sub.offset + sub.length;
    if (sub.format === 0) {
        const n = view.getUint16(sub.body);
        const key = left * 65536 + right;
        let lo = 0;
        let hi = Math.min(n, Math.floor((end - sub.body - 8) / 6)) - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >>> 1;
            const r = sub.body + 8 + mid * 6;
            const k = view.getUint16(r) * 65536 + view.getUint16(r + 2);
            if (k < key)
                lo = mid + 1;
            else if (k > key)
                hi = mid - 1;
            else
                return view.getInt16(r + 4);
        }
        return 0;
    }
    if (sub.format === 2) {
        const l = kernClass(view, sub.offset + view.getUint16(sub.body + 2), left);
        const r = kernClass(view, sub.offset + view.getUint16(sub.body + 4), right);
        // Class values are byte offsets from the subtable start; the left one includes the array
        // offset and must not point before it (read-fonts Subtable2::kerning).
        const array = view.getUint16(sub.body + 6);
        const p = sub.offset + l + r;
        if (l < array || p + 2 > end)
            return 0;
        return view.getInt16(p);
    }
    if (sub.format === 3) {
        const glyphs = view.getUint16(sub.body);
        const values = view.getUint8(sub.body + 2);
        const leftCount = view.getUint8(sub.body + 3);
        const rightCount = view.getUint8(sub.body + 4);
        const leftClasses = sub.body + 6 + values * 2;
        const rightClasses = leftClasses + glyphs;
        const indices = rightClasses + glyphs;
        // HarfBuzz KernSubTableFormat3 (hb-ot-kern-table.hh): its sanitizer drops a short subtable,
        // and glyphs past glyphCount read as class 0.
        if (indices + leftCount * rightCount > end)
            return 0;
        const l = left < glyphs ? view.getUint8(leftClasses + left) : 0;
        const r = right < glyphs ? view.getUint8(rightClasses + right) : 0;
        if (l >= leftCount || r >= rightCount)
            return 0;
        const index = view.getUint8(indices + l * rightCount + r);
        return index < values ? view.getInt16(sub.body + 6 + index * 2) : 0;
    }
    return 0;
}
function kernClass(view, table, glyph) {
    const first = view.getUint16(table);
    const count = view.getUint16(table + 2);
    const i = glyph - first;
    return i >= 0 && i < count ? view.getUint16(table + 4 + i * 2) : 0;
}
