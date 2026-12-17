import type { Face } from './face.js';
export interface VerticalMetrics {
    readonly ascender: number;
    readonly descender: number;
    readonly height: number;
}
/** FT_Face ascender, descender and height in font units, as sfnt_load_face sets them. */
export declare function freetypeVerticalMetrics(face: Face): VerticalMetrics;
/** set_font_metrics (ass_font.c): GDI-style ascender and descender that libass sizes by. */
export declare function libassVerticalMetrics(face: Face): VerticalMetrics;
/** FT_Size metrics after a size request: 16.16 scales and integer ppems. */
export interface SizeMetrics {
    readonly xScale: number;
    readonly yScale: number;
    readonly xPpem: number;
    readonly yPpem: number;
}
/**
 * ass_face_set_size: FT_Request_Size with FT_SIZE_REQUEST_TYPE_REAL_DIM, so `size` pixels span
 * ascender minus descender. libass loads glyphs at size 256 and scales them afterwards.
 */
export declare function realDimSize(face: Face, size: number, metrics?: VerticalMetrics): SizeMetrics;
/** tt_size_reset: hinted TrueType loads use scales rebuilt from integer ppems when head bit 3 is set. */
export declare function hintedSize(face: Face, size: SizeMetrics): SizeMetrics;
/** ass_font_get_asc_desc: scaled ascender and descender (26.6, descender positive). */
export declare function libassAscDesc(face: Face, size: SizeMetrics): {
    asc: number;
    desc: number;
};
/**
 * Horizontal advance (26.6) that FT_Load_Glyph with FT_LOAD_DEFAULT reports, which libass uses
 * for shaping (ass_glyph_metrics_construct). TrueType: in v40 backward compatibility mode
 * TT_Hint_Glyph keeps the unrounded phantom points, so ft_glyphslot_grid_fit_metrics rounds
 * pp2 - pp1 at the hinted scale. Fonts whose prep turns that mode off (INSTCTRL selector 3) would
 * need the bytecode interpreter and hdmx; none in the sampled catalog differ. CFF rounds the hmtx
 * advance at the requested scale. For `face.autohinted` faces this is the FT_LOAD_NO_AUTOHINT
 * value; the autohinter can differ by whole pixels (decision D9).
 */
export declare function nativeHintedAdvance(face: Face, glyph: number, size: SizeMetrics): number;
export declare function hintedAdvance(face: Face, glyph: number, size: SizeMetrics): number;
export declare function nativeHintedVerticalAdvance(face: Face, glyph: number, size: SizeMetrics): number;
/** Vertical advance (26.6) that FT_LOAD_DEFAULT reports; libass uses it for `@` fonts. */
export declare function hintedVerticalAdvance(face: Face, glyph: number, size: SizeMetrics): number;
