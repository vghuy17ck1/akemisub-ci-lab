// Assembles sfnt and TTC files from decoded tables.
/** Growable big-endian byte buffer. */
export class ByteWriter {
    bytes;
    length = 0;
    constructor(capacity) {
        this.bytes = new Uint8Array(Math.max(capacity, 64));
    }
    reserve(n) {
        const need = this.length + n;
        if (need <= this.bytes.length)
            return;
        const next = new Uint8Array(Math.max(need, this.bytes.length * 2));
        next.set(this.bytes.subarray(0, this.length));
        this.bytes = next;
    }
    u8(v) {
        this.reserve(1);
        this.bytes[this.length++] = v;
    }
    u16(v) {
        this.reserve(2);
        this.bytes[this.length++] = v >>> 8;
        this.bytes[this.length++] = v;
    }
    u32(v) {
        this.reserve(4);
        this.bytes[this.length++] = v >>> 24;
        this.bytes[this.length++] = v >>> 16;
        this.bytes[this.length++] = v >>> 8;
        this.bytes[this.length++] = v;
    }
    write(src) {
        this.reserve(src.length);
        this.bytes.set(src, this.length);
        this.length += src.length;
    }
    setU32(offset, v) {
        this.bytes[offset] = v >>> 24;
        this.bytes[offset + 1] = v >>> 16;
        this.bytes[offset + 2] = v >>> 8;
        this.bytes[offset + 3] = v;
    }
    pad4() {
        while ((this.length & 3) !== 0)
            this.u8(0);
    }
    result() {
        return this.bytes.subarray(0, this.length);
    }
}
/** Writes an sfnt offset table with zeroed directory entries; returns the directory offset. */
export function writeOffsetTable(out, flavor, tags) {
    const n = tags.length;
    let maxPow2 = 0;
    while (1 << (maxPow2 + 1) <= n)
        maxPow2++;
    const searchRange = (1 << maxPow2) << 4;
    out.u32(flavor);
    out.u16(n);
    out.u16(searchRange);
    out.u16(maxPow2);
    out.u16(n * 16 - searchRange);
    const directory = out.length;
    for (const t of tags) {
        out.u32(t);
        out.u32(0);
        out.u32(0);
        out.u32(0);
    }
    return directory;
}
/** Fills directory entry i; checksums are left zero since FreeType and browsers ignore them. */
export function setDirectoryEntry(out, directory, i, offset, length) {
    out.setU32(directory + i * 16 + 8, offset);
    out.setU32(directory + i * 16 + 12, length);
}
