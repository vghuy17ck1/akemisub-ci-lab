import type { FontClass } from '@akemisub/text';
export declare const FONT_INDEX_FORMAT = "akemisub-font-index";
export declare const FONT_COVERAGE_FORMAT = "akemisub-font-coverage";
export declare const FONT_INDEX_VERSION = 2;
export type FontFileFormat = 'ttf' | 'otf' | 'ttc' | 'woff' | 'woff2';
/** One face, with the names and attributes libass's get_font_info reads. */
export interface FontIndexFace {
    /** Font file URL, relative to the index unless absolute. */
    readonly url: string;
    /** File size in bytes. */
    readonly size: number;
    /** SHA-256 of the file, lowercase hex. */
    readonly sha256: string;
    readonly format: FontFileFormat;
    /** Face index inside a collection, 0 otherwise. */
    readonly faceIndex: number;
    /** Microsoft-platform name ID 1 records, all languages. */
    readonly families: readonly string[];
    /** Microsoft-platform name ID 4 records, all languages. */
    readonly fullNames: readonly string[];
    readonly postScriptName: string | null;
    /** FreeType reads the face with its CFF driver (libass check_postscript). */
    readonly isPostScript: boolean;
    /** usWeightClass remapped like ass_face_get_weight. */
    readonly weight: number;
    /** fsSelection bits as ass_face_get_style_flags reads them. */
    readonly italic: boolean;
    readonly bold: boolean;
    /** Class from OS/2 PANOSE and sFamilyClass. Left out when the font declares none, or by older indexes. */
    readonly fontClass?: FontClass;
    /** OS/2 ulCodePageRange1. Left out by older indexes and by indexes imported from a name list. */
    readonly codePages?: number;
    /** Index into `coverageShards`. */
    readonly coverage: number;
}
export interface FontIndex {
    readonly format: typeof FONT_INDEX_FORMAT;
    readonly version: 1 | 2;
    /** Built from a name list without the fonts (fonts.json import): one name per face, guessed weights. */
    readonly degraded?: boolean;
    readonly faces: readonly FontIndexFace[];
    /** Coverage shard URLs, relative to the index unless absolute. */
    readonly coverageShards: readonly string[];
}
/**
 * Code points with a glyph per face, as libass's check_glyph sees them. `ranges` holds pairs of
 * start delta (from the previous range end) and length.
 */
export interface FontCoverageShard {
    readonly format: typeof FONT_COVERAGE_FORMAT;
    readonly version: 1;
    readonly faces: Readonly<Record<string, readonly number[]>>;
}
/** Checks a parsed index file. Throws `font-index-invalid` naming the first bad field. */
export declare function parseFontIndex(json: unknown, source: string): FontIndex;
/** Checks a parsed coverage shard. */
export declare function parseCoverageShard(json: unknown, source: string): FontCoverageShard;
/** Sorted code point ranges from a shard entry: starts and ends (exclusive) interleaved. */
export declare function decodeCoverageRanges(ranges: readonly number[]): Uint32Array;
/** Inverse of decodeCoverageRanges, for index builders. Code points must be sorted and unique. */
export declare function encodeCoverageRanges(codepoints: Iterable<number>): number[];
/** Binary search in decoded ranges. */
export declare function rangesContain(ranges: Uint32Array, codepoint: number): boolean;
