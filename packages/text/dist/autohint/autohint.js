import { mulFix, pixRound } from '../fixed.js';
import { GlyphOutline } from '../outline.js';
import { computeStyleCoverage, DIGIT_FLAG, STYLE_MASK } from './gsub-coverage.js';
import { hintHoriEdges } from './hint.js';
import { computeUnscaledStyle, scaleStyle, } from './metrics.js';
import { AutohintOutline } from './outline.js';
import { ClusterShaper } from './shaper.js';
import { STYLES, WS_LATIN } from './styles-data.js';
import { Axis, computeHoriEdges, computeHoriSegments, linkHoriSegments } from './topo.js';
const UNSET = 0x7fffffff;
export class AutohintFace {
    face;
    isItalic;
    isFixedWidth;
    gstyles;
    shaper;
    unscaledStyles;
    scaledStyles;
    scratchGlyphOutline = new GlyphOutline();
    outline = new AutohintOutline();
    axis = new Axis();
    horiAdvances;
    vertAdvances;
    cachedXScale = -1;
    cachedYScale = -1;
    cachedXPpem = -1;
    cachedYPpem = -1;
    constructor(face) {
        this.face = face;
        // Match FreeType sfobjs.c: use OS/2 ITALIC|OBLIQUE bits when OS/2 exists, else head macStyle.
        this.isItalic = face.os2
            ? (face.os2.fsSelection & (1 | 512)) !== 0
            : (face.head.macStyle & 2) !== 0;
        this.isFixedWidth = (face.post?.isFixedPitch ?? 0) !== 0;
        this.unscaledStyles = new Array(STYLES.length);
        this.scaledStyles = new Array(STYLES.length);
        this.horiAdvances = new Int32Array(face.numGlyphs).fill(UNSET);
        this.vertAdvances = new Int32Array(face.numGlyphs).fill(UNSET);
    }
    horiAdvance(glyph, size) {
        if (glyph < 0 || glyph >= this.face.numGlyphs)
            return 0;
        this.ensureScale(size);
        const cached = this.horiAdvances[glyph];
        if (cached !== UNSET)
            return cached;
        const scaled = this.getScaledStyle(glyph, size);
        const gstyle = this.gstyles[glyph];
        const hAdvance = this.face.advanceWidth(this.face.glyfOutlines().metricsGlyph(glyph));
        let pp1x = 0;
        let pp2x = mulFix(hAdvance, scaled.xScale);
        // Only Default (Latin) non-italic faces run horizontal edge hinting in normal mode.
        if (scaled.writingSystem === WS_LATIN && !this.isItalic) {
            const loaded = this.outline.fill(this.face, glyph, this.scratchGlyphOutline);
            if (loaded && this.outline.pointCount > 0) {
                this.outline.scale(scaled.xScale, scaled.yScale);
                this.axis.resetHorizontal(this.outline.orientation);
                if (computeHoriSegments(this.outline, this.axis)) {
                    linkHoriSegments(this.outline, this.axis, scaled.maxWidth);
                    computeHoriEdges(this.axis, scaled.xScale, scaled.yScale, scaled.edgeDistanceThreshold);
                    if (this.axis.edgeCount > 0)
                        hintHoriEdges(this.outline, this.axis, scaled);
                }
                if (this.axis.edgeCount > 1) {
                    const lastEdge = this.axis.edgeCount - 1;
                    const edge1Opos = this.axis.edgeOpos[0];
                    const edge1Pos = this.axis.edgePos[0];
                    const edge2Opos = this.axis.edgeOpos[lastEdge];
                    const edge2Pos = this.axis.edgePos[lastEdge];
                    // Match afloader.c:429-464 phantom-point LSB/RSB adjustment.
                    const oldRsb = pp2x - edge2Opos;
                    const oldLsb = edge1Opos;
                    const newLsb = edge1Pos;
                    let pp1xUh = newLsb - oldLsb;
                    let pp2xUh = edge2Pos + oldRsb;
                    if (oldLsb < 24)
                        pp1xUh -= 8;
                    if (oldRsb < 24)
                        pp2xUh += 8;
                    pp1x = pixRound(pp1xUh);
                    pp2x = pixRound(pp2xUh);
                    if (pp1x >= newLsb && oldLsb > 0)
                        pp1x -= 64;
                    if (pp2x <= edge2Pos && oldRsb > 0)
                        pp2x += 64;
                }
                else {
                    pp1x = pixRound(pp1x);
                    pp2x = pixRound(pp2x);
                }
            }
            else {
                pp1x = pixRound(pp1x);
                pp2x = pixRound(pp2x);
            }
        }
        else {
            pp2x = pixRound(pp2x);
        }
        const isDigit = (gstyle & DIGIT_FLAG) !== 0;
        let adv;
        if (this.isFixedWidth || (isDigit && scaled.digitsHaveSameWidth)) {
            adv = mulFix(hAdvance, scaled.xScale);
        }
        else {
            adv = hAdvance !== 0 ? pp2x - pp1x : 0;
        }
        adv = pixRound(adv);
        this.horiAdvances[glyph] = adv;
        return adv;
    }
    vertAdvance(glyph, size, vAdvanceUnits) {
        if (glyph < 0 || glyph >= this.face.numGlyphs)
            return 0;
        this.ensureScale(size);
        const cached = this.vertAdvances[glyph];
        if (cached !== UNSET)
            return cached;
        const scaled = this.getScaledStyle(glyph, size);
        const adv = pixRound(mulFix(vAdvanceUnits, scaled.yScale));
        this.vertAdvances[glyph] = adv;
        return adv;
    }
    ensureScale(size) {
        if (size.xScale === this.cachedXScale &&
            size.yScale === this.cachedYScale &&
            size.xPpem === this.cachedXPpem &&
            size.yPpem === this.cachedYPpem) {
            return;
        }
        this.cachedXScale = size.xScale;
        this.cachedYScale = size.yScale;
        this.cachedXPpem = size.xPpem;
        this.cachedYPpem = size.yPpem;
        this.scaledStyles.fill(undefined);
        this.horiAdvances.fill(UNSET);
        this.vertAdvances.fill(UNSET);
    }
    getScaledStyle(glyph, size) {
        this.gstyles ??= computeStyleCoverage(this.face);
        let styleIndex = this.gstyles[glyph] & STYLE_MASK;
        let unscaled = this.unscaledStyles[styleIndex];
        if (!unscaled) {
            this.shaper ??= new ClusterShaper(this.face);
            unscaled = computeUnscaledStyle(this.face, styleIndex, this.gstyles, this.shaper, this.outline, this.axis, this.scratchGlyphOutline);
            styleIndex = unscaled.styleIndex;
            this.unscaledStyles[styleIndex] = unscaled;
        }
        let scaled = this.scaledStyles[styleIndex];
        if (!scaled) {
            scaled = scaleStyle(this.face, unscaled, size);
            this.scaledStyles[styleIndex] = scaled;
        }
        return scaled;
    }
}
