import { mulDiv, mulFix } from '../fixed.js';
import { computeDefaultBlues, computeDefaultHoriWidths } from './blues.js';
import { STYLE_MASK } from './gsub-coverage.js';
import { BLUE_ADJUSTMENT, NONE_DFLT_STYLE, STYLES, WS_DUMMY, WS_LATIN, } from './styles-data.js';
import { derivedConstant } from './topo.js';
const EMPTY_NUMS = [];
const EMPTY_BLUES = [];
const DIGIT_CP = [0];
function checkDigits(featureTag, shaper) {
    let started = false;
    let firstAdvance = 0;
    for (let cp = 0x30; cp <= 0x39; cp++) {
        DIGIT_CP[0] = cp;
        const count = shaper.shapeCluster(DIGIT_CP, featureTag);
        if (count !== 1)
            continue;
        const gid = shaper.glyphs[0];
        if (gid === 0)
            continue;
        const adv = shaper.advances[0];
        if (started) {
            if (adv !== firstAdvance)
                return false;
        }
        else {
            firstAdvance = adv;
            started = true;
        }
    }
    return true;
}
function makeDummyMetrics(styleIndex, writingSystem) {
    return {
        styleIndex,
        writingSystem,
        digitsHaveSameWidth: true,
        horiWidths: EMPTY_NUMS,
        maxWidth: 0,
        standardWidth: 0,
        edgeDistanceThreshold: 0,
        blues: EMPTY_BLUES,
    };
}
export function computeUnscaledStyle(face, styleIndex, gstyles, shaper, outline, axis, scratchOutline) {
    const style = STYLES[styleIndex];
    if (style.writingSystem !== WS_LATIN) {
        return makeDummyMetrics(styleIndex, style.writingSystem);
    }
    // Match aflatin.c:1146: symbol/non-Unicode charmaps get fallback standard width and no blues.
    if (face.cmap.unicodeIndex < 0) {
        const stdW = derivedConstant(face.unitsPerEm, 50);
        return {
            styleIndex,
            writingSystem: WS_LATIN,
            digitsHaveSameWidth: true,
            horiWidths: EMPTY_NUMS,
            maxWidth: 0,
            standardWidth: stdW,
            edgeDistanceThreshold: Math.trunc(stdW / 5),
            blues: EMPTY_BLUES,
        };
    }
    // Check digit equality first, then widths and blues (aflatin.c:1149).
    const digitsSame = checkDigits(style.feature, shaper);
    const wRes = computeDefaultHoriWidths(face, style, shaper, outline, axis, scratchOutline);
    const blues = computeDefaultBlues(face, style, shaper, scratchOutline);
    // If no blue zones were found for a Default-group style, reassign its glyphs to NONE.
    if (blues.length === 0) {
        for (let i = 0; i < gstyles.length; i++) {
            if ((gstyles[i] & STYLE_MASK) === styleIndex) {
                gstyles[i] = NONE_DFLT_STYLE;
            }
        }
        return makeDummyMetrics(NONE_DFLT_STYLE, WS_DUMMY);
    }
    const maxWidth = wRes.widths.length > 0 ? wRes.widths[wRes.widths.length - 1] : 0;
    return {
        styleIndex,
        writingSystem: WS_LATIN,
        digitsHaveSameWidth: digitsSame,
        horiWidths: wRes.widths,
        maxWidth,
        standardWidth: wRes.standardWidth,
        edgeDistanceThreshold: wRes.edgeDistanceThreshold,
        blues,
    };
}
export function scaleStyle(face, unscaled, size) {
    const xScale = size.xScale;
    let yScale = size.yScale;
    const xPpem = size.xPpem;
    if (unscaled.writingSystem !== WS_LATIN) {
        return {
            writingSystem: unscaled.writingSystem,
            digitsHaveSameWidth: unscaled.digitsHaveSameWidth,
            xScale,
            yScale,
            xPpem,
            maxWidth: 0,
            edgeDistanceThreshold: 0,
            standardWidth0: -1,
            isExtraLight: false,
        };
    }
    // Adjust yScale to align the x-height blue zone (aflatin.c:1211).
    let adjBlue;
    for (let i = 0; i < unscaled.blues.length; i++) {
        const b = unscaled.blues[i];
        if ((b.flags & BLUE_ADJUSTMENT) !== 0) {
            adjBlue = b;
            break;
        }
    }
    if (adjBlue) {
        const scaled = mulFix(adjBlue.overshoot, yScale);
        // FreeType default increase-x-height limit is 14 (AF_PROP_INCREASE_X_HEIGHT_MIN = 6).
        const threshold = xPpem >= 6 && xPpem <= 14 ? 52 : 40;
        const fitted = (scaled + threshold) & ~63;
        if (scaled !== fitted && scaled !== 0) {
            const newScale = mulDiv(yScale, fitted, scaled);
            let maxHeight = face.unitsPerEm;
            for (let i = 0; i < unscaled.blues.length; i++) {
                const b = unscaled.blues[i];
                if (b.ascender > maxHeight)
                    maxHeight = b.ascender;
                if (-b.descender > maxHeight)
                    maxHeight = -b.descender;
            }
            const dist = mulFix(maxHeight, newScale - yScale);
            if (dist > -128 && dist < 128)
                yScale = newScale;
        }
    }
    const standardWidth0 = unscaled.horiWidths.length > 0 ? mulFix(unscaled.horiWidths[0], xScale) : -1;
    const isExtraLight = mulFix(unscaled.standardWidth, xScale) < 40;
    return {
        writingSystem: WS_LATIN,
        digitsHaveSameWidth: unscaled.digitsHaveSameWidth,
        xScale,
        yScale,
        xPpem,
        maxWidth: unscaled.maxWidth,
        edgeDistanceThreshold: unscaled.edgeDistanceThreshold,
        standardWidth0,
        isExtraLight,
    };
}
