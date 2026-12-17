import { divFix, GlyphOutline, libassAscDesc, libassStyleFlags, libassWeight, mulFix, realDimSize, STYLE_BOLD, STYLE_ITALIC, } from '@akemisub/text';
import { DECO_ROTATE, DECO_STRIKETHROUGH, DECO_UNDERLINE } from '../ass/tags/state.js';
import { emboldenGlyphOutline, glyphOutlineOrientation } from './embolden.js';
import { convertFromGlyphOutline, italicizeGlyphOutline, OUTLINE_MAX, } from './outline.js';
const SCRATCH_GLYPH = new GlyphOutline(256, 32);
const SCRATCH_BOUNDS = new Int32Array(4);
// No BigInt (unlike @akemisub/text mulDiv), exact for 16.16 * int16 / 64.
function linearScaleAdvance(units, scale16) {
    let sign = 1;
    let a = units;
    let b = scale16;
    if (a < 0) {
        a = -a;
        sign = -sign;
    }
    if (b < 0) {
        b = -b;
        sign = -sign;
    }
    const prod = a * b + 32;
    const q = Math.floor(prod / 64);
    return sign < 0 ? -q : q;
}
function unhintedHorizontalAdvance(face, glyphId, xScale) {
    if (face.outlineFormat === 'truetype') {
        const glyf = face.glyfOutlines();
        const pp1 = glyf.phantomX(glyphId);
        const advance = face.advanceWidth(glyf.metricsGlyph(glyphId));
        return mulFix(pp1 + advance, xScale) - mulFix(pp1, xScale);
    }
    return mulFix(face.advanceWidth(glyphId), xScale);
}
function verticalMetricsScaled(face, glyphId, yScale, bounds) {
    const hasVhea = face.hasVerticalMetrics && (face.vhea?.numberOfMetrics ?? 0) > 0;
    let rawAdv;
    if (hasVhea && face.outlineFormat === 'truetype') {
        const glyf = face.glyfOutlines();
        const mg = glyf.metricsGlyph(glyphId);
        glyf.headerBounds(mg, bounds);
        const yMax = bounds[3];
        const tsb = face.topSideBearing(mg);
        const advH = face.advanceHeight(mg);
        const pp3y = mulFix(yMax + tsb, yScale);
        const pp4y = mulFix(yMax + tsb - advH, yScale);
        rawAdv = pp3y <= pp4y ? 0 : divFix(pp3y - pp4y, yScale) & 0xffff;
    }
    else if (hasVhea) {
        rawAdv = face.advanceHeight(glyphId);
    }
    else if (face.os2) {
        rawAdv = face.os2.sTypoAscender - face.os2.sTypoDescender;
    }
    else if (face.hhea) {
        rawAdv = face.hhea.ascender - face.hhea.descender;
    }
    else {
        rawAdv = 0;
    }
    return {
        metricsVertAdvance: mulFix(rawAdv, yScale),
        linearVertAdvance: linearScaleAdvance(rawAdv, yScale),
    };
}
// ass_font_get_glyph + ass_get_glyph_outline in libass/ass_font.c
export function buildGlyphOutline(face, fontSize, glyphId, bold, italic, flags, out, scratch = SCRATCH_GLYPH) {
    out.clear();
    if (glyphId < 0 || glyphId >= face.numGlyphs) {
        return { ok: false, advance: 0, asc: 0, desc: 0 };
    }
    const size = realDimSize(face, fontSize);
    if (!face.loadOutline(glyphId, size.xScale, size.yScale, scratch)) {
        return { ok: false, advance: 0, asc: 0, desc: 0 };
    }
    const styleFlags = libassStyleFlags(face);
    const isPostScript = face.outlineFormat === 'cff' || face.outlineFormat === 'cff2';
    if (!(styleFlags & STYLE_ITALIC) && italic > 55) {
        italicizeGlyphOutline(scratch, isPostScript);
    }
    if (!(styleFlags & STYLE_BOLD) && bold > libassWeight(face) + 150) {
        const str = Math.trunc(mulFix(face.unitsPerEm, size.yScale) / 64);
        emboldenGlyphOutline(scratch, str);
    }
    const yScale = size.yScale;
    const vm = verticalMetricsScaled(face, glyphId, yScale, SCRATCH_BOUNDS);
    let adv = unhintedHorizontalAdvance(face, glyphId, size.xScale);
    if (flags & DECO_ROTATE) {
        adv = (vm.linearVertAdvance + 512) >> 10;
    }
    let nLines = 0;
    let l0y0 = 0;
    let l0y1 = 0;
    let l1y0 = 0;
    let l1y1 = 0;
    if (adv > 0 && flags & DECO_UNDERLINE) {
        const ps = face.post;
        if (ps && ps.underlinePosition <= 0 && ps.underlineThickness > 0) {
            let pos = Math.floor((ps.underlinePosition * yScale + 0x8000) / 65536);
            const sz = Math.floor((ps.underlineThickness * yScale + 0x8000) / 65536);
            pos = -pos - (sz >> 1);
            if (pos >= -OUTLINE_MAX && pos + sz <= OUTLINE_MAX) {
                l0y0 = pos;
                l0y1 = pos + sz;
                nLines = 1;
            }
        }
    }
    if (adv > 0 && flags & DECO_STRIKETHROUGH) {
        const os2 = face.os2;
        if (os2 && os2.yStrikeoutPosition >= 0 && os2.yStrikeoutSize > 0) {
            let pos = Math.floor((os2.yStrikeoutPosition * yScale + 0x8000) / 65536);
            const sz = Math.floor((os2.yStrikeoutSize * yScale + 0x8000) / 65536);
            pos = -pos - (sz >> 1);
            if (pos >= -OUTLINE_MAX && pos + sz <= OUTLINE_MAX) {
                if (nLines === 0) {
                    l0y0 = pos;
                    l0y1 = pos + sz;
                }
                else {
                    l1y0 = pos;
                    l1y1 = pos + sz;
                }
                nLines++;
            }
        }
    }
    const { asc, desc } = libassAscDesc(face, size);
    if (scratch.pointCount === 0 && nLines === 0) {
        out.clear();
        return { ok: true, advance: adv, asc, desc };
    }
    const dir = nLines > 0 ? glyphOutlineOrientation(scratch) : 0;
    if (!convertFromGlyphOutline(out, scratch)) {
        out.clear();
        return { ok: false, advance: 0, asc: 0, desc: 0 };
    }
    if (flags & DECO_ROTATE) {
        let typoDesc = 0;
        const os2 = face.os2;
        if (os2) {
            typoDesc = Math.floor((os2.sTypoDescender * yScale + 0x8000) / 65536);
            if (Math.abs(typoDesc) > 2 * OUTLINE_MAX) {
                out.clear();
                return { ok: false, advance: 0, asc: 0, desc: 0 };
            }
        }
        const dv = vm.metricsVertAdvance + typoDesc;
        if (Math.abs(dv) > 2 * OUTLINE_MAX) {
            out.clear();
            return { ok: false, advance: 0, asc: 0, desc: 0 };
        }
        if (!out.rotate90(dv, -typoDesc)) {
            out.clear();
            return { ok: false, advance: 0, asc: 0, desc: 0 };
        }
    }
    if (nLines > 0) {
        out.ensure(out.nPoints + 4 * nLines, out.nSegments + 4 * nLines);
        const flip = dir !== 0;
        if (nLines >= 1) {
            out.addRect(0, flip ? l0y1 : l0y0, adv, flip ? l0y0 : l0y1);
        }
        if (nLines >= 2) {
            out.addRect(0, flip ? l1y1 : l1y0, adv, flip ? l1y0 : l1y1);
        }
    }
    return { ok: true, advance: adv, asc, desc };
}
