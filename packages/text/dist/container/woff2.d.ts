import type { Woff2Kernel } from '../woff2-kernel.js';
export interface Woff2Table {
    readonly tag: number;
    readonly transformed: boolean;
    /** Offset and length in the decompressed stream. */
    readonly srcOffset: number;
    readonly srcLength: number;
    /** origLength from the directory. */
    readonly origLength: number;
}
export interface Woff2Header {
    readonly flavor: number;
    readonly tables: readonly Woff2Table[];
    /** Table indices of each font in a collection; one entry covering all tables otherwise. */
    readonly fonts: readonly {
        flavor: number;
        tables: number[];
    }[];
    readonly collectionVersion: number;
    readonly compressedOffset: number;
    readonly compressedLength: number;
    readonly uncompressedSize: number;
}
/** Reads and validates the WOFF2 header and directories (ReadWOFF2Header). */
export declare function readWoff2Header(data: Uint8Array): Woff2Header;
/** Rebuilds the sfnt or TTC from the decompressed table stream (ConvertWOFF2ToTTF). */
export declare function reconstructWoff2(header: Woff2Header, stream: Uint8Array, kernel?: Woff2Kernel): Uint8Array;
