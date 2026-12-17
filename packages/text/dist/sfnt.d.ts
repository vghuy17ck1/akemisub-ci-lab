import { Face } from './face.js';
export declare const SFNT_TRUETYPE = 65536;
export declare const SFNT_OTTO: number;
export declare const SFNT_TRUE: number;
export declare const SFNT_TTCF: number;
export declare const SFNT_WOFF: number;
export declare const SFNT_WOFF2: number;
/** `unpacked` is a WOFF2 font from `decodeFontContainer` with `lazyGlyf`. */
export type FontFormat = 'sfnt' | 'ttc' | 'woff' | 'woff2' | 'unpacked' | 'unknown';
export declare function detectFormat(data: Uint8Array): FontFormat;
export interface FontFileOptions {
    /**
     * Read the file exactly as FreeType does. Default false: a maxp table the file ends inside, as
     * in some UVN fonts, is kept where FreeType drops it.
     */
    readonly strict?: boolean;
}
/** A decoded sfnt file or TTC collection. Faces are parsed on first access. */
export declare class FontFile {
    readonly data: Uint8Array;
    readonly faceCount: number;
    private readonly offsets;
    private readonly faces;
    private readonly strict;
    private readonly unpacked;
    constructor(data: Uint8Array, options?: FontFileOptions);
    face(index?: number): Face;
}
/** Parses an uncompressed sfnt or TTC. Use loadFontFile for WOFF and WOFF2. */
export declare function parseFontFile(data: Uint8Array, options?: FontFileOptions): FontFile;
