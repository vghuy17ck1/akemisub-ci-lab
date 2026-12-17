// DEFLATE (RFC 1951) and zlib (RFC 1950) decoding into a buffer of known size.
import { BitReader, buildHuffmanTable, huffmanTableSize, readSymbol } from './bits.js';
const LENGTH_BASE = Int32Array.of(3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258);
const LENGTH_EXTRA = Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0);
const DIST_BASE = Int32Array.of(1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577);
const DIST_EXTRA = Uint8Array.of(0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13);
const CODE_LENGTH_ORDER = Uint8Array.of(16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15);
let fixedTables;
/** Inflates a zlib stream (`zlib` true) or a raw DEFLATE stream; it must fill `out` exactly. */
export function inflateInto(data, out, zlib, format = 'deflate') {
    const br = new BitReader(data, format);
    if (zlib) {
        if (data.length < 6)
            throw br.error('stream is truncated');
        const cmf = data[0];
        const flg = data[1];
        if ((cmf & 15) !== 8 || cmf >> 4 > 7 || ((cmf << 8) | flg) % 31 !== 0 || (flg & 0x20) !== 0) {
            throw br.error('bad zlib header');
        }
        br.pos = 2;
    }
    const lit = new Int32Array(huffmanTableSize(288));
    const dist = new Int32Array(huffmanTableSize(32));
    const lengths = new Uint8Array(320);
    let pos = 0;
    let last = 0;
    while (last === 0) {
        last = br.bits(1);
        const type = br.bits(2);
        if (type === 0) {
            br.alignToByte();
            const len = br.bits(16);
            if ((len ^ 0xffff) !== br.bits(16))
                throw br.error('stored block length mismatch');
            if (pos + len > out.length)
                throw br.error('output exceeds the expected size');
            br.readBytes(out, pos, len);
            pos += len;
            continue;
        }
        let litTable;
        let distTable;
        if (type === 1) {
            fixedTables ??= buildFixedTables();
            litTable = fixedTables.lit;
            distTable = fixedTables.dist;
        }
        else if (type === 2) {
            readDynamicTables(br, lit, dist, lengths);
            litTable = lit;
            distTable = dist;
        }
        else {
            throw br.error('reserved block type');
        }
        for (;;) {
            const sym = readSymbol(br, litTable, 0);
            if (sym < 256) {
                if (pos >= out.length)
                    throw br.error('output exceeds the expected size');
                out[pos++] = sym;
                continue;
            }
            if (sym === 256)
                break;
            const li = sym - 257;
            if (li >= 29)
                throw br.error('bad length code');
            const length = LENGTH_BASE[li] + br.bits(LENGTH_EXTRA[li]);
            const di = readSymbol(br, distTable, 0);
            if (di >= 30)
                throw br.error('bad distance code');
            const distance = DIST_BASE[di] + br.bits(DIST_EXTRA[di]);
            if (distance > pos)
                throw br.error('distance is too far back');
            if (pos + length > out.length)
                throw br.error('output exceeds the expected size');
            for (let k = 0; k < length; k++, pos++)
                out[pos] = out[pos - distance];
        }
    }
    br.checkEnd();
    if (pos !== out.length)
        throw br.error('output is shorter than expected');
    if (zlib) {
        br.alignToByte();
        let adler = 0;
        for (let i = 0; i < 4; i++)
            adler = (adler << 8) | br.bits(8);
        br.checkEnd();
        if (adler >>> 0 !== adler32(out))
            throw br.error('adler-32 mismatch');
    }
}
function readDynamicTables(br, lit, dist, lengths) {
    const hlit = br.bits(5) + 257;
    const hdist = br.bits(5) + 1;
    const hclen = br.bits(4) + 4;
    if (hlit > 286 || hdist > 30)
        throw br.error('too many length or distance codes');
    lengths.fill(0, 0, 19);
    for (let i = 0; i < hclen; i++)
        lengths[CODE_LENGTH_ORDER[i]] = br.bits(3);
    // The code length table reuses the distance table storage.
    if (buildHuffmanTable(dist, 0, lengths, 19, 1) < 0)
        throw br.error('bad code length code');
    const total = hlit + hdist;
    let i = 0;
    while (i < total) {
        const sym = readSymbol(br, dist, 0);
        if (sym < 16) {
            lengths[i++] = sym;
            continue;
        }
        let value = 0;
        let repeat;
        if (sym === 16) {
            if (i === 0)
                throw br.error('repeat with no previous length');
            value = lengths[i - 1];
            repeat = 3 + br.bits(2);
        }
        else if (sym === 17) {
            repeat = 3 + br.bits(3);
        }
        else if (sym === 18) {
            repeat = 11 + br.bits(7);
        }
        else {
            throw br.error('bad code length symbol');
        }
        if (i + repeat > total)
            throw br.error('code lengths overflow');
        lengths.fill(value, i, i + repeat);
        i += repeat;
    }
    if (lengths[256] === 0)
        throw br.error('missing end-of-block code');
    if (buildHuffmanTable(lit, 0, lengths, hlit, 1) < 0)
        throw br.error('bad literal/length code');
    if (buildHuffmanTable(dist, 0, lengths.subarray(hlit, total), hdist, 1) < 0)
        throw br.error('bad distance code');
}
function buildFixedTables() {
    const lengths = new Uint8Array(288);
    lengths.fill(8, 0, 144);
    lengths.fill(9, 144, 256);
    lengths.fill(7, 256, 280);
    lengths.fill(8, 280, 288);
    const lit = new Int32Array(huffmanTableSize(288));
    buildHuffmanTable(lit, 0, lengths, 288, 1);
    const dist = new Int32Array(huffmanTableSize(32));
    buildHuffmanTable(dist, 0, lengths.fill(5, 0, 32), 32, 1);
    return { lit, dist };
}
function adler32(data) {
    let a = 1;
    let b = 0;
    let i = 0;
    while (i < data.length) {
        const end = Math.min(i + 5552, data.length);
        for (; i < end; i++) {
            a += data[i];
            b += a;
        }
        a %= 65521;
        b %= 65521;
    }
    return ((b << 16) | a) >>> 0;
}
