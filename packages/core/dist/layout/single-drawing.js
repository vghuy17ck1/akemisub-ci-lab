// The layout stages for an event that is one drawing. libass runs the whole text pipeline for it
// anyway (ass_render.c ass_render_event); with one glyph every stage in between reduces to the few
// stores below. `layoutText` falls back to the generic stages for anything else, and the test
// "single drawing layout" compares both on everything later stages read.
import { determineScripts, lrint } from '@akemisub/text';
import { EF_NONE, EVENT_HSCROLL } from '../ass/tags/state.js';
import { HALIGN_LEFT, lineShift } from './lines.js';
// the script of U+FFFC, the symbol of every drawing
const DRAWING_SCRIPT = (() => {
    const out = new Uint32Array(1);
    determineScripts(Uint32Array.of(0xfffc), 1, out);
    return out[0];
})();
/**
 * One glyph, a drawing, and no karaoke effect. Karaoke is the only stage that reads the effect, so
 * a drawing with one is left to the generic stages.
 *
 * @frameLoop
 */
export function isSingleDrawing(a) {
    return a.length === 1 && a.drawingTextId[0] >= 0 && a.effectType[0] === EF_NONE;
}
// split_style_runs, ass_shaper_find_runs, ass_shaper_shape and the BiDi step: one run, one
// paragraph at level 0, and shapeText only clears `skip` for a drawing.
/** @frameLoop */
export function resolveSingleDrawing(a) {
    a.startsNewRun[0] = 1;
    a.script[0] = DRAWING_SCRIPT;
    a.shapeRunId[0] = 0;
    a.skip[0] = 0;
    a.bidiLevels[0] = 0;
    a.cmap[0] = 0;
    if (a.wholeText)
        a.paragraphLevels[0] = 0;
}
// wrap_lines (one line, nothing to break or trim) and measure_text.
/** @frameLoop */
export function measureSingleDrawing(a, scale) {
    a.nLines = 1;
    a.ensureLines(1);
    const k = 1 / 64;
    const asc = Math.max(0, a.asc[0]);
    const desc = Math.max(0, a.desc[0]);
    a.lineAsc[0] = k * asc;
    a.lineDesc[0] = k * desc;
    a.height = k * asc + k * desc;
    // VSFilter's biased rounding of the border.
    a.borderBottom = Math.trunc(scale.borderScaleY * Math.max(0, a.borderY[0]) + 0.5);
    a.borderTop = a.borderBottom;
    a.textBorderX = Math.max(0, Math.trunc(scale.borderScaleX * Math.max(0, a.borderX[0]) + 0.5));
}
// reorder_text, align_lines, compute_string_bbox and apply_baseline_shear for one glyph at the
// start of the only line.
/** @frameLoop */
export function placeSingleDrawing(a, evtType, alignment, justifyTag, maxTextWidth) {
    a.posX[0] = a.offsetX[0];
    a.posY[0] = a.offsetY[0];
    let halign = alignment & 3;
    let justify = justifyTag;
    if (evtType & EVENT_HSCROLL) {
        justify = halign;
        halign = HALIGN_LEFT;
    }
    const width = a.clusterAdvanceX[0] / 64;
    const shift = lineShift(halign, justify, maxTextWidth, Math.max(0, width), width);
    a.posX[0] = a.posX[0] + lrint(shift * 64);
    a.bboxYMin = -a.lineAsc[0];
    a.bboxYMax = a.bboxYMin + a.height;
    const start = a.posX[0] / 64;
    a.bboxXMin = Math.min(32000, start);
    a.bboxXMax = Math.max(-32000, start + a.clusterAdvanceX[0] / 64);
    if (!a.scaleX[0] || !a.scaleY[0]) {
        a.skip[0] = 1;
        return;
    }
    const fay = (a.fay[0] / a.scaleX[0]) * a.scaleY[0];
    a.posY[0] = a.posY[0] + fay * a.offsetX[0];
}
