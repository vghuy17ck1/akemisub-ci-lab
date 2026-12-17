import { malformed } from './errors.js';
// Mac OS Roman bytes 0x80 to 0xff.
const MAC_ROMAN = 'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ';
export function readNames(view, offset, length) {
    if (length < 6)
        throw malformed('name', 'table is truncated');
    const count = view.getUint16(offset + 2);
    const storage = offset + view.getUint16(offset + 4);
    if (6 + count * 12 > length)
        throw malformed('name', 'records are truncated');
    const end = offset + length;
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    const out = [];
    for (let i = 0; i < count; i++) {
        const r = offset + 6 + i * 12;
        const platformId = view.getUint16(r);
        const encodingId = view.getUint16(r + 2);
        const start = storage + view.getUint16(r + 10);
        const size = view.getUint16(r + 8);
        // FreeType drops records whose string lies outside the table.
        if (start + size > end)
            continue;
        const raw = bytes.subarray(start, start + size);
        out.push({
            platformId,
            encodingId,
            languageId: view.getUint16(r + 4),
            nameId: view.getUint16(r + 6),
            value: decodeName(platformId, encodingId, raw),
            bytes: raw,
        });
    }
    return out;
}
function decodeName(platformId, encodingId, raw) {
    if (platformId === 0 || platformId === 3) {
        let s = '';
        for (let i = 0; i + 1 < raw.length; i += 2)
            s += String.fromCharCode((raw[i] << 8) | raw[i + 1]);
        return s;
    }
    if (platformId === 1 && encodingId === 0) {
        let s = '';
        for (const b of raw)
            s += b < 0x80 ? String.fromCharCode(b) : MAC_ROMAN[b - 0x80];
        return s;
    }
    return undefined;
}
