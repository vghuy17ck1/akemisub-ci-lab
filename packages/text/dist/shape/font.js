// A face at a size, as the shaper sees it: scaling, glyph callbacks and layout tables.
// Scaling follows HarfBuzz 15.0.0 hb-font.hh (hb_font_t::em_mult and friends).
import { readFeat, readMortChains, readMorxChains, readTrak, } from '../aat.js';
import { VARIANT_DEFAULT, VARIANT_NONE } from '../cmap.js';
import { FontError, malformed } from '../errors.js';
import { readKern } from '../kern.js';
import { checkLayoutLists } from '../layout.js';
import { tag } from '../tag.js';
import { arabicPuaSimplified, arabicPuaTraditional } from './arabic-pua.js';
// GDEF tables of these fonts are broken; HarfBuzz ignores them (hb-ot-layout.cc
// GDEF::is_blocklisted). Triples of GDEF, GSUB and GPOS table lengths.
const GDEF_BLOCKLIST = new Uint32Array([
    442, 2874, 42038, 430, 2874, 40662, 442, 2874, 39116, 430, 2874, 39374, 490, 3046, 41638, 478,
    3046, 41902, 898, 12554, 46470, 910, 12566, 47732, 928, 23298, 59332, 940, 23310, 60732, 964,
    23836, 60072, 976, 23832, 61456, 994, 24474, 60336, 1006, 24470, 61740, 1006, 24576, 61346, 1018,
    24572, 62828, 1006, 24576, 61352, 1018, 24572, 62834, 832, 7324, 47162, 844, 7302, 45474, 180,
    13054, 7254, 192, 12638, 7254, 192, 12690, 7254, 188, 248, 3852, 188, 264, 3426, 1058, 47032,
    11818, 1046, 47030, 12600, 1058, 71796, 16770, 1046, 71790, 17862, 1046, 71788, 17112, 1058,
    71794, 17514, 1330, 109904, 57938, 1330, 109904, 58972, 1004, 59092, 14836, 588, 5078, 14418, 588,
    5078, 14238, 894, 17162, 33960, 894, 17154, 34472, 816, 7868, 17052, 816, 7868, 17138,
]);
function gdefBlocklisted(gdef, gsub, gpos) {
    const list = GDEF_BLOCKLIST;
    for (let i = 0; i < list.length; i += 3)
        if (list[i] === gdef && list[i + 1] === gsub && list[i + 2] === gpos)
            return true;
    return false;
}
// A broken morx table HarfBuzz ignores (AALMAGHRIBI.ttf, harfbuzz#4108), by morx, GSUB and GDEF
// table lengths.
function morxBlocklisted(morx, gsub, gdef) {
    return morx === 19892 && gsub === 2794 && gdef === 340;
}
function checked(header) {
    if (header)
        checkLayoutLists(header);
    return header;
}
/** C roundf: halves round away from zero. */
export function roundf(v) {
    return v < 0 ? -Math.floor(-v + 0.5) : Math.floor(v + 0.5);
}
export class ShapeFont {
    face;
    view;
    upem;
    gsub;
    gpos;
    gdef;
    kern;
    /** The trak table, when the font has a readable one. */
    trak;
    /** True when the font has a STAT table; HarfRust applies trak only then. */
    hasStat;
    /** Chains of a readable morx table that is not blocklisted, else of a readable mort table. */
    morx;
    /** True when `morx` holds mort chains. */
    morxLegacy;
    /** AAT feature names from feat; empty without the table. */
    feat;
    /** Absolute offset of the ltag table, -1 for none. */
    ltag;
    /** Point size for tracking, 0 for none (12 pt is used). */
    ptem = 0;
    /** Tables that could not be read and are treated as absent. */
    tableErrors = [];
    /** Glyph callbacks in use; this object by default. */
    funcs = this;
    xScale;
    yScale;
    /** Pixels per em for Device tables, 0 for none. */
    xPpem = 0;
    yPpem = 0;
    xMult = 0;
    yMult = 0;
    xMultF = 0;
    yMultF = 0;
    static USE_TYPO_METRICS = 0x80;
    bounds = new Int32Array(4);
    extentsOut = new Int32Array(4);
    symbolFontPage;
    constructor(face) {
        this.face = face;
        this.view = face.view;
        this.upem = face.unitsPerEm;
        this.gsub = this.read('GSUB', () => checked(face.gsub));
        this.gpos = this.read('GPOS', () => checked(face.gpos));
        const gdef = this.read('GDEF', () => {
            const table = face.gdef;
            table?.check();
            return table;
        });
        const blocked = gdefBlocklisted(face.tableLength(tag('GDEF')), face.tableLength(tag('GSUB')), face.tableLength(tag('GPOS')));
        this.gdef = blocked ? undefined : gdef;
        const kernOffset = face.tableOffset(tag('kern'));
        this.kern =
            (kernOffset < 0
                ? undefined
                : this.read('kern', () => readKern(face.view, kernOffset, face.tableLength(tag('kern'))))) ?? [];
        const trakOffset = face.tableOffset(tag('trak'));
        this.trak =
            trakOffset < 0
                ? undefined
                : this.read('trak', () => readTrak(face.view, trakOffset, face.tableLength(tag('trak'))));
        this.hasStat = face.hasTable('STAT');
        const morxOffset = face.tableOffset(tag('morx'));
        const morxLength = face.tableLength(tag('morx'));
        this.morx =
            morxOffset < 0 ||
                morxBlocklisted(morxLength, face.tableLength(tag('GSUB')), face.tableLength(tag('GDEF')))
                ? undefined
                : this.read('morx', () => readMorxChains(face.view, morxOffset, morxLength));
        const mortOffset = face.tableOffset(tag('mort'));
        this.morxLegacy = this.morx === undefined && mortOffset >= 0;
        if (this.morxLegacy)
            this.morx = this.read('mort', () => readMortChains(face.view, mortOffset, face.tableLength(tag('mort'))));
        const featOffset = face.tableOffset(tag('feat'));
        this.feat =
            (featOffset < 0
                ? undefined
                : this.read('feat', () => readFeat(face.view, featOffset, face.tableLength(tag('feat'))))) ?? [];
        this.ltag = face.tableOffset(tag('ltag'));
        // Legacy Arabic symbol fonts name their code page in the high byte of fsSelection.
        const os2 = face.os2;
        this.symbolFontPage =
            face.cmap.shapingSymbol && os2?.version === 0 ? os2.fsSelection & 0xff00 : 0;
        this.xScale = this.upem;
        this.yScale = this.upem;
        this.setScale(this.upem, this.upem);
    }
    read(table, get) {
        try {
            return get();
        }
        catch (e) {
            // A read past the end of the table surfaces as RangeError.
            if (e instanceof RangeError)
                this.tableErrors.push(malformed(table, 'table is truncated'));
            else if (e instanceof FontError)
                this.tableErrors.push(e);
            else
                throw e;
            return undefined;
        }
    }
    /** Sets the size of the em in output units, as hb_font_set_scale. */
    setScale(xScale, yScale) {
        this.xScale = xScale;
        this.yScale = yScale;
        const upem = this.upem;
        this.xMult = Math.trunc((xScale * 0x10000) / upem);
        this.yMult = Math.trunc((yScale * 0x10000) / upem);
        this.xMultF = Math.fround(Math.fround(xScale) / upem);
        this.yMultF = Math.fround(Math.fround(yScale) / upem);
    }
    setPpem(xPpem, yPpem) {
        this.xPpem = xPpem;
        this.yPpem = yPpem;
    }
    /** Font units to output units, rounding half up. */
    emScaleX(v) {
        return Math.floor((v * this.xMult + 32768) / 65536);
    }
    emScaleY(v) {
        return Math.floor((v * this.yMult + 32768) / 65536);
    }
    /** Font units to output units as a C float, unrounded. */
    emFScaleX(v) {
        return Math.fround(v * this.xMultF);
    }
    emFScaleY(v) {
        return Math.fround(v * this.yMultF);
    }
    /** Device table pixels to output units (HintingDevice::get_delta). */
    deviceX(pixels) {
        return pixels === 0 ? 0 : Math.trunc((pixels * this.xScale) / this.xPpem);
    }
    deviceY(pixels) {
        return pixels === 0 ? 0 : Math.trunc((pixels * this.yScale) / this.yPpem);
    }
    nominalGlyph(codepoint) {
        const glyph = this.face.cmap.shapingGlyph(codepoint);
        if (glyph !== 0 || this.symbolFontPage === 0)
            return glyph;
        let pua = 0;
        if (this.symbolFontPage === 0xb200)
            pua = arabicPuaSimplified(codepoint);
        else if (this.symbolFontPage === 0xb300)
            pua = arabicPuaTraditional(codepoint);
        return pua === 0 ? 0 : this.face.cmap.shapingGlyph(pua);
    }
    variationGlyph(codepoint, selector) {
        const v = this.face.cmap.variant(codepoint, selector);
        if (v === VARIANT_NONE)
            return 0;
        return v === VARIANT_DEFAULT ? this.face.cmap.shapingGlyph(codepoint) : v;
    }
    hAdvance(glyph) {
        const face = this.face;
        // Without hmtx HarfBuzz advances half an em (hb-ot-hmtx-table.hh default_advance).
        if (!face.hasHorizontalMetrics)
            return this.emScaleX(Math.floor(face.unitsPerEm / 2));
        return this.emScaleX(face.advanceWidth(glyph));
    }
    vAdvance(glyph) {
        const face = this.face;
        if (face.hasVerticalMetrics)
            return -this.emScaleY(face.advanceHeight(glyph));
        return this.hExtent(false) - this.hExtent(true);
    }
    vOrigin(glyph, out) {
        const face = this.face;
        out[0] = Math.trunc(this.funcs.hAdvance(glyph) / 2);
        const vorg = face.verticalOriginY(glyph);
        if (vorg !== undefined) {
            out[1] = roundf(this.emFScaleY(vorg));
            return;
        }
        const b = this.bounds;
        if (face.hasVerticalMetrics && face.glyphHeaderBounds(glyph, b)) {
            out[1] = roundf(this.emFScaleY(face.topSideBearing(glyph) + b[3]));
            return;
        }
        // Without vertical metrics the ink is centred on the line (hb_ot_get_glyph_v_origins).
        const ascender = this.hExtent(true);
        const descender = this.hExtent(false);
        const ext = this.extentsOut;
        out[1] = this.funcs.extents(glyph, ext)
            ? ext[1] + Math.floor((ascender - descender + ext[3]) / 2)
            : ascender;
    }
    /** Scaled ascender or descender as hb_ot_get_font_h_extents, with HarfBuzz's fallback. */
    hExtent(ascender) {
        const face = this.face;
        const os2 = face.os2;
        let value;
        if (os2 && (os2.fsSelection & ShapeFont.USE_TYPO_METRICS) !== 0)
            value = ascender ? os2.sTypoAscender : os2.sTypoDescender;
        else if (face.hhea)
            value = ascender ? face.hhea.ascender : face.hhea.descender;
        if (value !== undefined)
            return roundf(this.emFScaleY(ascender ? Math.abs(value) : -Math.abs(value)));
        const fallback = Math.trunc(this.yScale * 0.8);
        return ascender ? fallback : fallback - this.yScale;
    }
    extents(glyph, out) {
        const b = this.bounds;
        if (!this.face.glyphHeaderBounds(glyph, b))
            return false;
        const xMin = b[0];
        const yMin = b[1];
        const xMax = b[2];
        const yMax = b[3];
        // hb_font_t::scale_glyph_extents: floor the top left, ceil the bottom right.
        const x1 = this.emFScaleX(xMin);
        const y1 = this.emFScaleY(yMax);
        const x2 = Math.fround(x1 + this.emFScaleX(xMax - xMin));
        const y2 = Math.fround(y1 + this.emFScaleY(yMin - yMax));
        const left = Math.floor(x1);
        const top = Math.floor(y1);
        out[0] = left;
        out[1] = top;
        out[2] = Math.ceil(x2) - left;
        out[3] = Math.ceil(y2) - top;
        return true;
    }
}
