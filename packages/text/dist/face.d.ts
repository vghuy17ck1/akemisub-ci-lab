import type { AutohintFace } from './autohint/autohint.js';
import type { CffOutlines } from './cff/cff.js';
import { Cmap } from './cmap.js';
import { type UnpackedGlyf } from './container/woff2-unpacked.js';
import { GlyfOutlines } from './glyf.js';
import { Gdef, type LayoutHeader } from './layout.js';
import { type NameRecord } from './name.js';
import type { GlyphOutline } from './outline.js';
export interface HeadTable {
    readonly unitsPerEm: number;
    readonly flags: number;
    readonly xMin: number;
    readonly yMin: number;
    readonly xMax: number;
    readonly yMax: number;
    readonly macStyle: number;
    readonly indexToLocFormat: number;
}
/** hhea or vhea: ascender, descender and line gap are the vertical names for both. */
export interface MetricsHeader {
    readonly ascender: number;
    readonly descender: number;
    readonly lineGap: number;
    readonly advanceMax: number;
    readonly caretSlopeRise: number;
    readonly caretSlopeRun: number;
    readonly caretOffset: number;
    readonly numberOfMetrics: number;
}
/** OS/2 fields. Missing when the table is absent or shorter than its version requires. */
export interface Os2Table {
    readonly version: number;
    readonly xAvgCharWidth: number;
    readonly usWeightClass: number;
    readonly usWidthClass: number;
    readonly fsType: number;
    readonly ySubscriptXSize: number;
    readonly ySubscriptYSize: number;
    readonly ySubscriptXOffset: number;
    readonly ySubscriptYOffset: number;
    readonly ySuperscriptXSize: number;
    readonly ySuperscriptYSize: number;
    readonly ySuperscriptXOffset: number;
    readonly ySuperscriptYOffset: number;
    readonly yStrikeoutSize: number;
    readonly yStrikeoutPosition: number;
    readonly sFamilyClass: number;
    readonly panose: Uint8Array;
    readonly ulUnicodeRange: readonly [number, number, number, number];
    readonly achVendID: string;
    readonly fsSelection: number;
    readonly usFirstCharIndex: number;
    readonly usLastCharIndex: number;
    readonly sTypoAscender: number;
    readonly sTypoDescender: number;
    readonly sTypoLineGap: number;
    readonly usWinAscent: number;
    readonly usWinDescent: number;
    readonly ulCodePageRange: readonly [number, number];
    readonly sxHeight: number;
    readonly sCapHeight: number;
    readonly usDefaultChar: number;
    readonly usBreakChar: number;
    readonly usMaxContext: number;
    readonly usLowerOpticalPointSize: number;
    readonly usUpperOpticalPointSize: number;
}
export interface PostTable {
    readonly version: number;
    /** 16.16 fixed. */
    readonly italicAngle: number;
    readonly underlinePosition: number;
    readonly underlineThickness: number;
    readonly isFixedPitch: number;
}
export type OutlineFormat = 'truetype' | 'cff' | 'cff2' | 'none';
export declare class Face {
    readonly data: Uint8Array;
    readonly view: DataView;
    /** Index in a TTC, else 0. */
    readonly index: number;
    readonly sfntVersion: number;
    readonly head: HeadTable;
    readonly numGlyphs: number;
    /** maxp runs past the end of the file and was kept, where FreeType drops it. */
    readonly maxpClipped: boolean;
    /** maxp 1.0 maxSizeOfInstructions, 0 for version 0.5. */
    readonly maxSizeOfInstructions: number;
    readonly hhea: MetricsHeader | undefined;
    readonly vhea: MetricsHeader | undefined;
    readonly os2: Os2Table | undefined;
    readonly post: PostTable | undefined;
    readonly outlineFormat: OutlineFormat;
    private readonly tableTags;
    private readonly tableOffsets;
    private readonly tableLengths;
    private hmtxOffset;
    private hmtxLength;
    private vmtxOffset;
    private vmtxLength;
    private cmapCache;
    private gsubCache;
    private gposCache;
    private gdefCache;
    private namesCache;
    private glyf;
    private readonly unpacked;
    private cff;
    private autohintCache;
    /**
     * `strict` reads the file exactly as FreeType does, see `FontFileOptions`. `unpacked` gives the
     * glyphs of an unpacked WOFF2 font, whose data has no glyf and loca.
     */
    constructor(data: Uint8Array, offset: number, index: number, strict?: boolean, unpacked?: UnpackedGlyf);
    /** The whole font file. `data` is not one for an unpacked WOFF2 font, which is rebuilt here. */
    sfntData(): Uint8Array;
    get unitsPerEm(): number;
    /** Table tags present in this face. */
    tables(): string[];
    hasTable(name: string): boolean;
    /** The raw table bytes, a view into the font data. */
    table(name: string): Uint8Array | undefined;
    /** Offset of a table in `data`, or -1. */
    tableOffset(t: number): number;
    tableLength(t: number): number;
    get cmap(): Cmap;
    /** GSUB header offsets, or undefined when the face has no GSUB. */
    get gsub(): LayoutHeader | undefined;
    /** GPOS header offsets, or undefined when the face has no GPOS. */
    get gpos(): LayoutHeader | undefined;
    get gdef(): Gdef | undefined;
    private layoutHeader;
    /** Glyph for a codepoint through the charmap FreeType selects by default, 0 when missing. */
    glyphIndex(codepoint: number): number;
    /** All name records. Microsoft and Unicode platform strings are decoded from UTF-16BE. */
    names(): readonly NameRecord[];
    /** Decoded Microsoft-platform strings for one name ID, in table order. */
    microsoftNames(nameId: number): string[];
    /** hmtx advance in font units, FreeType's tt_face_get_metrics. */
    advanceWidth(glyph: number): number;
    leftSideBearing(glyph: number): number;
    /** vmtx advance in font units, 0 without vmtx. */
    advanceHeight(glyph: number): number;
    topSideBearing(glyph: number): number;
    get hasHorizontalMetrics(): boolean;
    get hasVerticalMetrics(): boolean;
    /** VORG vertical origin y for a glyph, or undefined without VORG. */
    verticalOriginY(glyph: number): number | undefined;
    /**
     * True when FT_Load_Glyph with FT_LOAD_DEFAULT hands this face to the autohinter: TrueType
     * outlines, no fpgm and a prep of at most 7 bytes. FreeType 2.14 loosened this rule (commit
     * 202297eb); 2.13 also required maxSizeOfInstructions 0 and no prep.
     */
    get autohinted(): boolean;
    /**
     * Loads a glyph outline scaled with FT_MulFix by `xScale`/`yScale` (16.16, font units to 26.6),
     * as FreeType does without hinting. Pass 0x10000 for font units. Returns false for a bad glyph id.
     */
    loadOutline(glyph: number, xScale: number, yScale: number, out: GlyphOutline): boolean;
    /** glyf bounding box from the glyph header, all zero for empty glyphs; undefined for CFF. */
    glyphHeaderBounds(glyph: number, out: Int32Array): boolean;
    glyfOutlines(): GlyfOutlines;
    cffOutlines(): CffOutlines;
    autohinter(): AutohintFace;
    private findTable;
    private readHead;
    private readOutlineFormat;
    private has;
    private hasStrikes;
    private checkMetricsTables;
    private checkOutlineTables;
    private readNumGlyphs;
    private readMaxInstructions;
    private readMetricsHeader;
    private readOs2;
    private readPost;
    private longMetric;
}
