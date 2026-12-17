// Windows code pages for fonts whose only Microsoft cmap is Shift-JIS, GBK, Big5, Wansung or Johab.
// Each page is a lazy chunk, loaded when a face with such a cmap is opened.
import { base64Bytes } from '../base64.js';
/** Code page per Microsoft cmap encoding ID 2 to 6, or 0. */
export function codePageForEncoding(encodingId) {
    switch (encodingId) {
        case 2:
            return 932;
        case 3:
            return 936;
        case 4:
            return 950;
        case 5:
            return 949;
        case 6:
            return 1361;
        default:
            return 0;
    }
}
const tables = new Map();
/** Loads a code page for codePageEncode. */
export async function loadCodePage(codePage) {
    if (tables.has(codePage))
        return;
    let data;
    switch (codePage) {
        case 932:
            data = (await import('./cp932.js')).CP932;
            break;
        case 936:
            data = (await import('./cp936.js')).CP936;
            break;
        case 949:
            data = (await import('./cp949.js')).CP949;
            break;
        case 950:
            data = (await import('./cp950.js')).CP950;
            break;
        case 1361:
            data = (await import('./cp1361.js')).CP1361;
            break;
        default:
            throw new RangeError(`no table for code page ${codePage}`);
    }
    tables.set(codePage, decodeTable(data));
}
/**
 * libass convert_unicode_to_mb: the code page bytes packed big-endian, 0 when the code point has
 * no exact mapping or the page is not loaded.
 */
export function codePageEncode(codePage, codepoint) {
    const table = tables.get(codePage);
    if (!table || codepoint > 0xffff)
        return 0;
    return table[codepoint];
}
// Pairs of LEB128 code point delta and u16 big-endian code. All mapped code points are in the BMP.
function decodeTable(base64) {
    const bytes = base64Bytes(base64);
    const table = new Uint16Array(0x10000);
    let codepoint = 0;
    let i = 0;
    while (i < bytes.length) {
        let delta = 0;
        let shift = 0;
        let b;
        do {
            b = bytes[i++];
            delta |= (b & 0x7f) << shift;
            shift += 7;
        } while (b & 0x80);
        codepoint += delta;
        table[codepoint] = (bytes[i] << 8) | bytes[i + 1];
        i += 2;
    }
    return table;
}
