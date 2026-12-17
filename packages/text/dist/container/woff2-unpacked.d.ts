import { type Woff2Header } from './woff2.js';
import { Woff2Glyf } from './woff2-glyf.js';
export declare const UNPACKED_SIGNATURE: number;
/** Where the sfnt directory starts: after the signature and the offset of the glyph index. */
export declare const UNPACKED_DIRECTORY = 8;
export interface UnpackedGlyf {
    readonly glyf: Woff2Glyf;
    readonly index: Uint32Array;
}
/**
 * True for one font whose only transform is that of glyf and loca. A transformed hmtx needs the
 * xMin of every glyph, so such a font is rebuilt whole, as is a collection.
 */
export declare function canUnpack(header: Woff2Header): boolean;
/** The buffer for a font `canUnpack` accepts. Decompress into `stream`, then call `seal`. */
export declare function allocateUnpacked(header: Woff2Header): {
    data: Uint8Array;
    stream: Uint8Array;
};
/** Writes the directory and the glyph index. Throws for a glyf table that cannot be rebuilt. */
export declare function sealUnpacked(header: Woff2Header, data: Uint8Array): Uint8Array;
/** The glyphs of an unpacked buffer. */
export declare function unpackedGlyf(data: Uint8Array): UnpackedGlyf;
/** The sfnt of an unpacked buffer, for code that needs a real font file. */
export declare function rebuildUnpacked(data: Uint8Array): Uint8Array;
