import { FontError } from '../errors.js';
export declare class BitReader {
    readonly data: Uint8Array;
    readonly end: number;
    readonly format: string;
    pos: number;
    acc: number;
    count: number;
    constructor(data: Uint8Array, format: string, start?: number, end?: number);
    /** Tops the accumulator up to at least 25 bits; zeros are read past the end. */
    fill(): void;
    /** Reads n bits, 0 to 24. */
    bits(n: number): number;
    /** Drops bits up to the next byte boundary and returns them. */
    alignToByte(): number;
    /** Copies n bytes after alignToByte. */
    readBytes(out: Uint8Array, offset: number, n: number): void;
    /** Bytes consumed so far, counting a partial byte as whole. */
    consumed(): number;
    /** Throws when more bits were consumed than the input holds. */
    checkEnd(): void;
    error(message: string): FontError;
}
/** Largest table, root plus sub-tables, for an alphabet of up to 32 * (i + 1) symbols. */
export declare const MAX_HUFFMAN_TABLE_SIZE: Int32Array<ArrayBuffer>;
export declare function huffmanTableSize(alphabetSize: number): number;
/**
 * Builds a table with an 8-bit root at table[tableOffset]. Entries hold length << 16 | symbol.
 * A lone symbol costs `singleBits` bits. Returns the table size, or -1 if the code is not complete.
 */
export declare function buildHuffmanTable(table: Int32Array, tableOffset: number, lengths: Int32Array | Uint8Array, size: number, singleBits: number): number;
/** Decodes one symbol from the table at table[offset]. */
export declare function readSymbol(br: BitReader, table: Int32Array, offset: number): number;
