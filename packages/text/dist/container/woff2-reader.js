// Big endian reads with bounds checks, for the WOFF2 header and tables.
import { malformed } from '../errors.js';
export class Reader {
    data;
    table;
    pos = 0;
    constructor(data, table) {
        this.data = data;
        this.table = table;
    }
    need(n) {
        if (this.pos + n > this.data.length)
            throw malformed(this.table, 'data is truncated');
    }
    u8() {
        this.need(1);
        return this.data[this.pos++];
    }
    u16() {
        this.need(2);
        const v = (this.data[this.pos] << 8) | this.data[this.pos + 1];
        this.pos += 2;
        return v;
    }
    u32() {
        this.need(4);
        const d = this.data;
        const p = this.pos;
        this.pos += 4;
        return ((d[p] << 24) | (d[p + 1] << 16) | (d[p + 2] << 8) | d[p + 3]) >>> 0;
    }
    skip(n) {
        this.need(n);
        this.pos += n;
    }
    bytes(n) {
        this.need(n);
        const v = this.data.subarray(this.pos, this.pos + n);
        this.pos += n;
        return v;
    }
    /** UIntBase128 (ReadBase128). */
    base128() {
        let result = 0;
        for (let i = 0; i < 5; i++) {
            const code = this.u8();
            if (i === 0 && code === 0x80)
                throw malformed(this.table, 'UIntBase128 has a leading zero');
            if (result >= 0x2000000)
                throw malformed(this.table, 'UIntBase128 overflows');
            result = result * 128 + (code & 0x7f);
            if ((code & 0x80) === 0)
                return result;
        }
        throw malformed(this.table, 'UIntBase128 is too long');
    }
    /** 255UInt16 (Read255UShort). */
    u255() {
        const code = this.u8();
        if (code === 253)
            return this.u16();
        if (code === 255)
            return this.u8() + 253;
        if (code === 254)
            return this.u8() + 506;
        return code;
    }
}
