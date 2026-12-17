// Screen placement of an event: libass ass_render.c ass_render_event from the base point to the
// EventImages box, calculate_rotation_params and the position part of render_and_combine_glyphs.
import { lrint } from '@akemisub/text';
import { EVENT_HSCROLL, EVENT_POSITIONED, EVENT_VSCROLL, SCROLL_BT, SCROLL_LR, SCROLL_RL, SCROLL_TB, } from '../ass/tags/state.js';
import { HALIGN_CENTER, HALIGN_LEFT, HALIGN_RIGHT, VALIGN_CENTER, VALIGN_SUB, VALIGN_TOP, } from './lines.js';
/** The box an event covers on screen, libass EventImages, moved by collision handling. */
export class EventPlacement {
    eventIndex = 0;
    layer = 0;
    readOrder = 0;
    top = 0;
    left = 0;
    width = 0;
    height = 0;
    detectCollisions = 0;
    shiftDirection = 0;
    /** Vertical shift fix_collisions applied, in pixels. */
    shift = 0;
}
/** @frameLoop */
function lround(x) {
    return x < 0 ? -Math.round(-x) : Math.round(x);
}
/** @frameLoop */
function basePointX(a, alignment) {
    const h = alignment & 3;
    if (h === HALIGN_LEFT)
        return a.bboxXMin;
    if (h === HALIGN_CENTER)
        return (a.bboxXMax + a.bboxXMin) / 2;
    if (h === HALIGN_RIGHT)
        return a.bboxXMax;
    return 0;
}
/** @frameLoop */
function basePointY(a, alignment) {
    const v = alignment & 12;
    if (v === VALIGN_TOP)
        return a.bboxYMin;
    if (v === VALIGN_CENTER)
        return (a.bboxYMax + a.bboxYMin) / 2;
    if (v === VALIGN_SUB)
        return a.bboxYMax;
    return 0;
}
/**
 * Device position of the text origin and the event clip, in screen pixels.
 *
 * @frameLoop
 */
export function placeEvent(a, s) {
    const ev = a.evalBuf;
    const type = ev.evtType;
    const explicit = ev.explicit;
    const valign = ev.alignment & 12;
    let x = 0;
    let y = 0;
    // Positioned first: scrolling overrides the position on its own axis.
    if (type & EVENT_POSITIONED) {
        x = s.x2scrPos(ev.posX) - basePointX(a, ev.alignment);
        y = s.y2scrPos(ev.posY) - basePointY(a, ev.alignment);
    }
    if (type & EVENT_HSCROLL) {
        if (ev.scrollDirection === SCROLL_RL)
            x = s.x2scrPos(s.playResX - ev.scrollShift);
        else if (ev.scrollDirection === SCROLL_LR)
            x = s.x2scrPos(ev.scrollShift) - (a.bboxXMax - a.bboxXMin);
    }
    else if (!(type & EVENT_POSITIONED)) {
        x = s.x2scrLeft(explicit, a.marginL);
    }
    if (type & EVENT_VSCROLL) {
        if (ev.scrollDirection === SCROLL_TB)
            y = s.y2scr(explicit, ev.scrollY0 + ev.scrollShift) - a.bboxYMax;
        else if (ev.scrollDirection === SCROLL_BT)
            y = s.y2scr(explicit, ev.scrollY1 - ev.scrollShift) - a.bboxYMin;
    }
    else if (!(type & EVENT_POSITIONED)) {
        const asc0 = a.lineAsc[0];
        if (valign === VALIGN_TOP) {
            y = s.y2scrTop(explicit, a.marginV) + asc0;
        }
        else if (valign === VALIGN_CENTER) {
            y = s.y2scr(explicit, s.playResY / 2) - (a.bboxYMax + a.bboxYMin) / 2;
        }
        else {
            const linePos = explicit ? 0 : s.linePosition;
            const bottom = s.y2scrSub(explicit, s.playResY - a.marginV) - (explicit ? 0 : s.bottomInset);
            const top = s.y2scrTop(explicit, 0);
            y = bottom + ((top - bottom) * linePos) / 100;
            y -= a.height;
            y += asc0;
            // A high line position stops at the top of the screen.
            if (y < top + asc0 && linePos > 0)
                y = top + asc0;
        }
    }
    a.deviceX = x;
    a.deviceY = y;
    if (explicit || !s.useMargins) {
        a.clipX0 = lround(s.x2scrPosScaled(ev.clipX0));
        a.clipX1 = lround(s.x2scrPosScaled(ev.clipX1));
        a.clipY0 = lround(s.y2scrPos(ev.clipY0));
        a.clipY1 = lround(s.y2scrPos(ev.clipY1));
        if (explicit) {
            const zx = s.leftMargin;
            const zy = s.topMargin;
            a.clipX0 = Math.max(a.clipX0, zx);
            a.clipY0 = Math.max(a.clipY0, zy);
            a.clipX1 = Math.min(a.clipX1, zx + s.frameContentWidth);
            a.clipY1 = Math.min(a.clipY1, zy + s.frameContentHeight);
        }
    }
    else {
        a.clipX0 = 0;
        a.clipY0 = 0;
        a.clipX1 = s.frameWidth;
        a.clipY1 = s.frameHeight;
    }
    if (type & EVENT_VSCROLL) {
        a.clipY0 = Math.max(a.clipY0, lround(s.y2scrPos(ev.scrollY0)));
        a.clipY1 = Math.min(a.clipY1, lround(s.y2scrPos(ev.scrollY1)));
    }
}
// calculate_rotation_params: glyph positions relative to the rotation origin, plus the shadow.
/** @frameLoop */
export function rotationShifts(a, s) {
    const ev = a.evalBuf;
    let cx;
    let cy;
    if (ev.haveOrigin) {
        cx = s.x2scrPos(ev.orgX);
        cy = s.y2scrPos(ev.orgY);
    }
    else {
        cx = a.deviceX + basePointX(a, ev.alignment);
        cy = a.deviceY + basePointY(a, ev.alignment);
    }
    const n = a.length;
    for (let i = 0; i < n; i++) {
        for (let g = i; g >= 0; g = a.next[g]) {
            a.shiftX[g] =
                a.posX[g] +
                    lrint((a.deviceX - cx + (a.shadowX[g] * s.borderScaleX) / s.parScaleX) * 64);
            a.shiftY[g] =
                a.posY[g] +
                    lrint((a.deviceY - cy + a.shadowY[g] * s.borderScaleY) * 64);
        }
    }
}
// render_and_combine_glyphs moves visible glyphs to screen coordinates, with PAR applied to x.
/** @frameLoop */
export function screenPositions(a, s) {
    const left = s.leftMargin;
    const x = (a.deviceX - left) * s.parScaleX + left;
    const y = lrint(a.deviceY * 64);
    const n = a.length;
    for (let i = 0; i < n; i++) {
        if (a.skip[i])
            continue;
        for (let g = i; g >= 0; g = a.next[g]) {
            a.posX[g] = lrint((x + (a.posX[g] / 64) * s.parScaleX) * 64);
            a.posY[g] = y + a.posY[g];
        }
    }
}
/**
 * The EventImages box, before collisions.
 *
 * @frameLoop
 */
export function eventBox(a, s, out) {
    const ev = a.evalBuf;
    out.top = Math.trunc(a.deviceY - a.lineAsc[0] - a.borderTop);
    out.height = Math.trunc(a.height + a.borderBottom + a.borderTop);
    out.left = Math.trunc((a.deviceX + a.bboxXMin) * s.parScaleX - a.textBorderX + 0.5);
    out.width = Math.trunc((a.bboxXMax - a.bboxXMin) * s.parScaleX + 2 * a.textBorderX + 0.5);
    out.detectCollisions = ev.detectCollisions;
    out.shiftDirection = (ev.alignment & 12) === VALIGN_SUB ? -1 : 1;
    out.shift = 0;
}
