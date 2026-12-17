// Visual order and line placement: libass ass_shaper.c ass_shaper_reorder and ass_render.c
// reorder_text, align_lines, compute_string_bbox, apply_baseline_shear.
import { BC_B, lrint } from '@akemisub/text';
import { ASS_JUSTIFY_CENTER, ASS_JUSTIFY_LEFT, ASS_JUSTIFY_RIGHT } from '../ass/model.js';
import { EVENT_HSCROLL } from '../ass/tags/state.js';
export const HALIGN_LEFT = 1;
export const HALIGN_CENTER = 2;
export const HALIGN_RIGHT = 3;
export const VALIGN_SUB = 0;
export const VALIGN_TOP = 4;
export const VALIGN_CENTER = 8;
/** @frameLoop */
export function reorderText(a, lineSpacing) {
    const n = a.length;
    const bidi = a.bidi;
    const cmap = a.cmap;
    let lastBreak = 0;
    let paragraph = 0;
    for (let i = 0; i < n; i++) {
        if (i === n - 1 ||
            a.linebreak[i + 1] ||
            bidi.classes[i] === BC_B ||
            (!a.wholeText && (a.startsNewRun[i + 1] || a.hspacing[i] !== 0))) {
            const level = a.wholeText ? a.paragraphLevels[paragraph] : a.baseDirection;
            bidi.reorderLine(lastBreak, i + 1, level, cmap, lastBreak);
            lastBreak = i + 1;
            if (a.wholeText && bidi.classes[i] === BC_B)
                paragraph++;
        }
    }
    // FriBidi applies L1 to the levels in place.
    for (let i = 0; i < n; i++)
        a.bidiLevels[i] = bidi.lineLevels[i];
    let penX = 0;
    let penY = 0;
    let line = 1;
    for (let i = 0; i < n; i++) {
        const c = cmap[i];
        if (a.linebreak[i]) {
            penX = 0;
            penY += lrint(a.lineDesc[line - 1] * 64);
            penY += lrint(a.lineAsc[line] * 64);
            penY += lrint(lineSpacing * 64);
            line++;
        }
        if (a.skip[c])
            continue;
        let x = penX;
        let y = penY;
        penX += a.clusterAdvanceX[c];
        penY += a.clusterAdvanceY[c];
        for (let g = c; g >= 0; g = a.next[g]) {
            a.posX[g] = a.offsetX[g] + x;
            a.posY[g] = a.offsetY[g] + y;
            x += a.advanceX[g];
            y += a.advanceY[g];
        }
    }
}
/** @frameLoop */
function lineWidthGlyph(a, i) {
    const s = a.symbol[i];
    return !a.skip[i] && s !== 0x0a && s !== 0 ? a.clusterAdvanceX[i] / 64 : 0;
}
/** How far a line of `width` moves right in the text box, from the horizontal alignment and the justify. @frameLoop */
export function lineShift(halign, justify, maxTextWidth, maxWidth, width) {
    let shift = 0;
    if (halign === HALIGN_LEFT) {
        if (justify === ASS_JUSTIFY_RIGHT)
            shift = maxWidth - width;
        else if (justify === ASS_JUSTIFY_CENTER)
            shift = (maxWidth - width) / 2;
    }
    else if (halign === HALIGN_RIGHT) {
        if (justify === ASS_JUSTIFY_LEFT)
            shift = maxTextWidth - maxWidth;
        else if (justify === ASS_JUSTIFY_CENTER)
            shift = maxTextWidth - maxWidth + (maxWidth - width) / 2;
        else
            shift = maxTextWidth - width;
    }
    else if (halign === HALIGN_CENTER) {
        if (justify === ASS_JUSTIFY_LEFT)
            shift = (maxTextWidth - maxWidth) / 2;
        else if (justify === ASS_JUSTIFY_RIGHT)
            shift = (maxTextWidth - maxWidth) / 2 + maxWidth - width;
        else
            shift = (maxTextWidth - width) / 2;
    }
    return shift;
}
// align_lines
/** @frameLoop */
export function alignLines(a, evtType, alignment, justifyTag, maxTextWidth) {
    const n = a.length;
    let halign = alignment & 3;
    let justify = justifyTag;
    if (evtType & EVENT_HSCROLL) {
        justify = halign;
        halign = HALIGN_LEFT;
    }
    let width = 0;
    let maxWidth = 0;
    for (let i = 0; i <= n; i++) {
        if (i === n || a.linebreak[i]) {
            maxWidth = Math.max(maxWidth, width);
            width = 0;
        }
        if (i < n)
            width += lineWidthGlyph(a, i);
    }
    let lastBreak = -1;
    width = 0;
    for (let i = 0; i <= n; i++) {
        if (i === n || a.linebreak[i]) {
            const d = lrint(lineShift(halign, justify, maxTextWidth, maxWidth, width) * 64);
            for (let j = lastBreak + 1; j < i; j++) {
                for (let g = j; g >= 0; g = a.next[g])
                    a.posX[g] = a.posX[g] + d;
            }
            lastBreak = i - 1;
            width = 0;
        }
        if (i < n)
            width += lineWidthGlyph(a, i);
    }
}
// compute_string_bbox
/** @frameLoop */
export function computeStringBbox(a) {
    const n = a.length;
    if (n <= 0) {
        a.bboxXMin = 0;
        a.bboxXMax = 0;
        a.bboxYMin = 0;
        a.bboxYMax = 0;
        return;
    }
    a.bboxXMin = 32000;
    a.bboxXMax = -32000;
    a.bboxYMin = -a.lineAsc[0];
    a.bboxYMax = a.bboxYMin + a.height;
    for (let i = 0; i < n; i++) {
        if (a.skip[i])
            continue;
        const s = a.posX[i] / 64;
        const e = s + a.clusterAdvanceX[i] / 64;
        a.bboxXMin = Math.min(a.bboxXMin, s);
        a.bboxXMax = Math.max(a.bboxXMax, e);
    }
}
// apply_baseline_shear. pos.y and the shear are int32, so each sum truncates.
/** @frameLoop */
export function applyBaselineShear(a) {
    const n = a.length;
    let shear = 0;
    for (let i = 0; i < n; i++) {
        const c = a.cmap[i];
        if (a.linebreak[i] || (!a.wholeTextExplicit && a.startsNewRun[i]))
            shear = 0;
        if (!a.scaleX[c] || !a.scaleY[c])
            a.skip[c] = 1;
        if (a.skip[c])
            continue;
        const fay = (a.fay[c] / a.scaleX[c]) * a.scaleY[c];
        for (let g = c; g >= 0; g = a.next[g]) {
            a.posY[g] = a.posY[g] + (shear + fay * a.offsetX[g]);
            shear = Math.trunc(shear + fay * a.advanceX[g]);
        }
    }
}
