/** Growable big-endian byte buffer. */
export declare class ByteWriter {
    bytes: Uint8Array;
    length: number;
    constructor(capacity: number);
    reserve(n: number): void;
    u8(v: number): void;
    u16(v: number): void;
    u32(v: number): void;
    write(src: Uint8Array): void;
    setU32(offset: number, v: number): void;
    pad4(): void;
    result(): Uint8Array;
}
/** Writes an sfnt offset table with zeroed directory entries; returns the directory offset. */
export declare function writeOffsetTable(out: ByteWriter, flavor: number, tags: readonly number[]): number;
/** Fills directory entry i; checksums are left zero since FreeType and browsers ignore them. */
export declare function setDirectoryEntry(out: ByteWriter, directory: number, i: number, offset: number, length: number): void;
