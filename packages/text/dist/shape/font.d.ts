import { type AatFeature, type MorxChain, type Trak } from '../aat.js';
import { FontError } from '../errors.js';
import type { Face } from '../face.js';
import { type KernSubtable } from '../kern.js';
import { type Gdef, type LayoutHeader } from '../layout.js';
/** Glyph callbacks. A host such as the libass layer replaces them with its own metrics. */
export interface FontFuncs {
    /** Glyph for a code point, 0 when the font has none. */
    nominalGlyph(codepoint: number): number;
    /** Glyph for a variation sequence, 0 when the font has none. */
    variationGlyph(codepoint: number, selector: number): number;
    /** Horizontal advance in scaled units. */
    hAdvance(glyph: number): number;
    /** Vertical advance in scaled units; negative, as advances grow downward. */
    vAdvance(glyph: number): number;
    /** Vertical origin in scaled units into out: x, y. */
    vOrigin(glyph: number, out: Int32Array): void;
    /** Ink box in scaled units into out: x bearing, y bearing, width, height (height negative). */
    extents(glyph: number, out: Int32Array): boolean;
}
/** C roundf: halves round away from zero. */
export declare function roundf(v: number): number;
export declare class ShapeFont implements FontFuncs {
    readonly face: Face;
    readonly view: DataView;
    readonly upem: number;
    readonly gsub: LayoutHeader | undefined;
    readonly gpos: LayoutHeader | undefined;
    readonly gdef: Gdef | undefined;
    readonly kern: readonly KernSubtable[];
    /** The trak table, when the font has a readable one. */
    readonly trak: Trak | undefined;
    /** True when the font has a STAT table; HarfRust applies trak only then. */
    readonly hasStat: boolean;
    /** Chains of a readable morx table that is not blocklisted, else of a readable mort table. */
    readonly morx: readonly MorxChain[] | undefined;
    /** True when `morx` holds mort chains. */
    readonly morxLegacy: boolean;
    /** AAT feature names from feat; empty without the table. */
    readonly feat: readonly AatFeature[];
    /** Absolute offset of the ltag table, -1 for none. */
    readonly ltag: number;
    /** Point size for tracking, 0 for none (12 pt is used). */
    ptem: number;
    /** Tables that could not be read and are treated as absent. */
    readonly tableErrors: FontError[];
    /** Glyph callbacks in use; this object by default. */
    funcs: FontFuncs;
    xScale: number;
    yScale: number;
    /** Pixels per em for Device tables, 0 for none. */
    xPpem: number;
    yPpem: number;
    private xMult;
    private yMult;
    private xMultF;
    private yMultF;
    private static readonly USE_TYPO_METRICS;
    private readonly bounds;
    private readonly extentsOut;
    private readonly symbolFontPage;
    constructor(face: Face);
    private read;
    /** Sets the size of the em in output units, as hb_font_set_scale. */
    setScale(xScale: number, yScale: number): void;
    setPpem(xPpem: number, yPpem: number): void;
    /** Font units to output units, rounding half up. */
    emScaleX(v: number): number;
    emScaleY(v: number): number;
    /** Font units to output units as a C float, unrounded. */
    emFScaleX(v: number): number;
    emFScaleY(v: number): number;
    /** Device table pixels to output units (HintingDevice::get_delta). */
    deviceX(pixels: number): number;
    deviceY(pixels: number): number;
    nominalGlyph(codepoint: number): number;
    variationGlyph(codepoint: number, selector: number): number;
    hAdvance(glyph: number): number;
    vAdvance(glyph: number): number;
    vOrigin(glyph: number, out: Int32Array): void;
    /** Scaled ascender or descender as hb_ot_get_font_h_extents, with HarfBuzz's fallback. */
    private hExtent;
    extents(glyph: number, out: Int32Array): boolean;
}
