// LSB-first bit reader and canonical Huffman tables shared by inflate and Brotli.
// The table layout follows google/brotli js/decode.js (MIT, Copyright Google Inc.).
import { FontError } from '../errors.js';
export class BitReader {
    data;
    end;
    format;
    pos;
    acc = 0;
    count = 0;
    constructor(data, format, start = 0, end = data.length) {
        this.data = data;
        this.format = format;
        this.pos = start;
        this.end = end;
    }
    /** Tops the accumulator up to at least 25 bits; zeros are read past the end. */
    fill() {
        // away from the end, without the per-byte checks and field writes
        if (this.pos + 4 <= this.end) {
            const data = this.data;
            let pos = this.pos;
            let acc = this.acc;
            let count = this.count;
            while (count <= 24) {
                acc |= data[pos++] << count;
                count += 8;
            }
            this.pos = pos;
            this.acc = acc;
            this.count = count;
            return;
        }
        while (this.count <= 24) {
            if (this.pos >= this.end + 8)
                throw this.error('stream is truncated');
            const b = this.pos < this.end ? this.data[this.pos] : 0;
            this.pos++;
            this.acc |= b << this.count;
            this.count += 8;
        }
    }
    /** Reads n bits, 0 to 24. */
    bits(n) {
        if (this.count < n)
            this.fill();
        const v = this.acc & ((1 << n) - 1);
        this.acc = n === 32 ? 0 : this.acc >>> n;
        this.count -= n;
        return v;
    }
    /** Drops bits up to the next byte boundary and returns them. */
    alignToByte() {
        return this.bits(this.count & 7);
    }
    /** Copies n bytes after alignToByte. */
    readBytes(out, offset, n) {
        let o = offset;
        let left = n;
        while (left > 0 && this.count >= 8) {
            out[o++] = this.bits(8);
            left--;
        }
        if (left === 0)
            return;
        if (this.pos + left > this.end)
            throw this.error('stream is truncated');
        out.set(this.data.subarray(this.pos, this.pos + left), o);
        this.pos += left;
    }
    /** Bytes consumed so far, counting a partial byte as whole. */
    consumed() {
        return this.pos - (this.count >> 3);
    }
    /** Throws when more bits were consumed than the input holds. */
    checkEnd() {
        if (this.consumed() > this.end)
            throw this.error('stream is truncated');
    }
    error(message) {
        return new FontError('font-malformed', this.format, message);
    }
}
/** Largest table, root plus sub-tables, for an alphabet of up to 32 * (i + 1) symbols. */
export const MAX_HUFFMAN_TABLE_SIZE = Int32Array.of(256, 402, 436, 468, 500, 534, 566, 598, 630, 662, 694, 726, 758, 790, 822, 854, 886, 920, 952, 984, 1016, 1048, 1080);
export function huffmanTableSize(alphabetSize) {
    return MAX_HUFFMAN_TABLE_SIZE[(alphabetSize + 31) >> 5];
}
const ROOT_BITS = 8;
const INVALID_ENTRY = (1 << 16) | 0xffff;
const count = new Int32Array(16);
const offsets = new Int32Array(16);
let sorted = new Int32Array(1024);
/**
 * Builds a table with an 8-bit root at table[tableOffset]. Entries hold length << 16 | symbol.
 * A lone symbol costs `singleBits` bits. Returns the table size, or -1 if the code is not complete.
 */
export function buildHuffmanTable(table, tableOffset, lengths, size, singleBits) {
    count.fill(0);
    for (let sym = 0; sym < size; sym++)
        count[lengths[sym]]++;
    count[0] = 0;
    let left = 1;
    let symbols = 0;
    for (let len = 1; len <= 15; len++) {
        left = (left << 1) - count[len];
        if (left < 0)
            return -1;
        symbols += count[len];
    }
    let totalSize = 1 << ROOT_BITS;
    if (symbols === 0) {
        table.fill(INVALID_ENTRY, tableOffset, tableOffset + totalSize);
        return totalSize;
    }
    if (sorted.length < symbols)
        sorted = new Int32Array(symbols);
    offsets[1] = 0;
    for (let len = 1; len < 15; len++)
        offsets[len + 1] = offsets[len] + count[len];
    for (let sym = 0; sym < size; sym++) {
        const len = lengths[sym];
        if (len !== 0)
            sorted[offsets[len]++] = sym;
    }
    if (symbols === 1) {
        table.fill((singleBits << 16) | sorted[0], tableOffset, tableOffset + totalSize);
        return totalSize;
    }
    if (left !== 0)
        return -1;
    let key = 0;
    let symbol = 0;
    let step = 1;
    let tableSize = totalSize;
    for (let len = 1; len <= ROOT_BITS; len++) {
        step <<= 1;
        while (count[len] > 0) {
            replicateValue(table, tableOffset + key, step, tableSize, (len << 16) | sorted[symbol++]);
            key = nextKey(key, len);
            count[len]--;
        }
    }
    const mask = totalSize - 1;
    let low = -1;
    let current = tableOffset;
    step = 1;
    for (let len = ROOT_BITS + 1; len <= 15; len++) {
        step <<= 1;
        while (count[len] > 0) {
            if ((key & mask) !== low) {
                current += tableSize;
                const bits = nextTableBits(len);
                tableSize = 1 << bits;
                totalSize += tableSize;
                low = key & mask;
                table[tableOffset + low] = ((bits + ROOT_BITS) << 16) | (current - tableOffset - low);
            }
            replicateValue(table, current + (key >> ROOT_BITS), step, tableSize, ((len - ROOT_BITS) << 16) | sorted[symbol++]);
            key = nextKey(key, len);
            count[len]--;
        }
    }
    return totalSize;
}
/** Decodes one symbol from the table at table[offset]. */
export function readSymbol(br, table, offset) {
    if (br.count < 15)
        br.fill();
    const v = br.acc;
    let index = offset + (v & 0xff);
    let entry = table[index];
    const bits = entry >> 16;
    if (bits <= ROOT_BITS) {
        br.acc = v >>> bits;
        br.count -= bits;
        return entry & 0xffff;
    }
    index += (entry & 0xffff) + ((v & ((1 << bits) - 1)) >>> ROOT_BITS);
    entry = table[index];
    const used = (entry >> 16) + ROOT_BITS;
    br.acc = v >>> used;
    br.count -= used;
    return entry & 0xffff;
}
function nextKey(key, len) {
    let step = 1 << (len - 1);
    while ((key & step) !== 0)
        step >>= 1;
    return (key & (step - 1)) + step;
}
function replicateValue(table, offset, step, end, item) {
    let pos = end;
    while (pos > 0) {
        pos -= step;
        table[offset + pos] = item;
    }
}
function nextTableBits(len) {
    let bits = len;
    let left = 1 << (bits - ROOT_BITS);
    while (bits < 15) {
        left -= count[bits];
        if (left <= 0)
            break;
        bits++;
        left <<= 1;
    }
    return bits - ROOT_BITS;
}
