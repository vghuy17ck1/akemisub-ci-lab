import { divFix, lrint, mulFix, pixRound, toInt16 } from './fixed.js';
/** FT_Face ascender, descender and height in font units, as sfnt_load_face sets them. */
export function freetypeVerticalMetrics(face) {
    const os2 = face.os2;
    const hhea = face.hhea;
    let ascender;
    let descender;
    let height;
    if (os2 && os2.fsSelection & 128) {
        ascender = os2.sTypoAscender;
        descender = os2.sTypoDescender;
        height = ascender - descender + os2.sTypoLineGap;
    }
    else {
        ascender = hhea?.ascender ?? 0;
        descender = hhea?.descender ?? 0;
        height = ascender - descender + (hhea?.lineGap ?? 0);
        if (ascender === 0 && descender === 0 && os2) {
            if (os2.sTypoAscender || os2.sTypoDescender) {
                ascender = os2.sTypoAscender;
                descender = os2.sTypoDescender;
                height = ascender - descender + os2.sTypoLineGap;
            }
            else {
                ascender = toInt16(os2.usWinAscent);
                descender = toInt16(-toInt16(os2.usWinDescent));
                height = ascender - descender;
            }
        }
    }
    return { ascender, descender: toInt16(descender), height: toInt16(height) };
}
/** set_font_metrics (ass_font.c): GDI-style ascender and descender that libass sizes by. */
export function libassVerticalMetrics(face) {
    const os2 = face.os2;
    let { ascender, descender, height } = freetypeVerticalMetrics(face);
    if (os2 && toInt16(os2.usWinAscent) + toInt16(os2.usWinDescent) !== 0) {
        ascender = toInt16(os2.usWinAscent);
        descender = toInt16(-toInt16(os2.usWinDescent));
        height = toInt16(ascender - descender);
    }
    if (ascender - descender === 0 || height === 0) {
        if (os2 && os2.sTypoAscender - os2.sTypoDescender !== 0) {
            ascender = os2.sTypoAscender;
            descender = os2.sTypoDescender;
        }
        else {
            ascender = face.head.yMax;
            descender = face.head.yMin;
        }
        height = toInt16(ascender - descender);
    }
    return { ascender, descender, height };
}
/**
 * ass_face_set_size: FT_Request_Size with FT_SIZE_REQUEST_TYPE_REAL_DIM, so `size` pixels span
 * ascender minus descender. libass loads glyphs at size 256 and scales them afterwards.
 */
export function realDimSize(face, size, metrics = libassVerticalMetrics(face)) {
    const h = Math.abs(metrics.ascender - metrics.descender);
    const scale = divFix(lrint(size * 64), h);
    // FT_Request_Metrics: ppems come from the em size for every request type but NOMINAL.
    const ppem = pixRound(mulFix(face.unitsPerEm, scale)) >> 6;
    return { xScale: scale, yScale: scale, xPpem: ppem, yPpem: ppem };
}
/** tt_size_reset: hinted TrueType loads use scales rebuilt from integer ppems when head bit 3 is set. */
export function hintedSize(face, size) {
    if (face.outlineFormat !== 'truetype' || !(face.head.flags & 8))
        return size;
    return {
        xScale: divFix(size.xPpem * 64, face.unitsPerEm),
        yScale: divFix(size.yPpem * 64, face.unitsPerEm),
        xPpem: size.xPpem,
        yPpem: size.yPpem,
    };
}
/** ass_font_get_asc_desc: scaled ascender and descender (26.6, descender positive). */
export function libassAscDesc(face, size) {
    const m = libassVerticalMetrics(face);
    return { asc: mulFix(m.ascender, size.yScale), desc: mulFix(-m.descender, size.yScale) };
}
/**
 * Horizontal advance (26.6) that FT_Load_Glyph with FT_LOAD_DEFAULT reports, which libass uses
 * for shaping (ass_glyph_metrics_construct). TrueType: in v40 backward compatibility mode
 * TT_Hint_Glyph keeps the unrounded phantom points, so ft_glyphslot_grid_fit_metrics rounds
 * pp2 - pp1 at the hinted scale. Fonts whose prep turns that mode off (INSTCTRL selector 3) would
 * need the bytecode interpreter and hdmx; none in the sampled catalog differ. CFF rounds the hmtx
 * advance at the requested scale. For `face.autohinted` faces this is the FT_LOAD_NO_AUTOHINT
 * value; the autohinter can differ by whole pixels (decision D9).
 */
export function nativeHintedAdvance(face, glyph, size) {
    if (face.outlineFormat === 'truetype') {
        const scale = hintedSize(face, size).xScale;
        const glyf = face.glyfOutlines();
        const pp1 = glyf.phantomX(glyph);
        const advance = face.advanceWidth(glyf.metricsGlyph(glyph));
        return pixRound(mulFix(pp1 + advance, scale) - mulFix(pp1, scale));
    }
    return pixRound(mulFix(face.advanceWidth(glyph), size.xScale));
}
export function hintedAdvance(face, glyph, size) {
    if (face.autohinted)
        return face.autohinter().horiAdvance(glyph, size);
    return nativeHintedAdvance(face, glyph, size);
}
/** Unscaled vertical advance as FreeType's TT_Get_VMetrics and the CFF loader pick it. */
function verticalAdvanceUnits(face, glyph) {
    if (face.hasVerticalMetrics && (face.vhea?.numberOfMetrics ?? 0) > 0)
        return face.advanceHeight(glyph);
    const os2 = face.os2;
    if (os2)
        return os2.sTypoAscender - os2.sTypoDescender;
    return (face.hhea?.ascender ?? 0) - (face.hhea?.descender ?? 0);
}
export function nativeHintedVerticalAdvance(face, glyph, size) {
    return pixRound(mulFix(verticalAdvanceUnits(face, glyph), hintedSize(face, size).yScale));
}
/** Vertical advance (26.6) that FT_LOAD_DEFAULT reports; libass uses it for `@` fonts. */
export function hintedVerticalAdvance(face, glyph, size) {
    if (face.autohinted) {
        return face.autohinter().vertAdvance(glyph, size, verticalAdvanceUnits(face, glyph));
    }
    return nativeHintedVerticalAdvance(face, glyph, size);
}
