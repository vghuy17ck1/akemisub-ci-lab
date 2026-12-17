// Outlines, glyph boxes and the preliminary pen: libass ass_render.c get_outline_glyph,
// retrieve_glyphs, preliminary_layout.
import { lrint } from '@akemisub/text';
/** @frameLoop */
export function retrieveGlyphs(a, program, scale, outlines) {
    const n = a.length;
    for (let i = 0; i < n; i++) {
        for (let g = i; g >= 0; g = a.next[g])
            loadOutline(a, program, scale, outlines, g);
        // Extra space after an italic to non-italic change.
        if (i && a.italic[i - 1] && !a.italic[i]) {
            let back = i - 1;
            while (back && a.bboxGlyphXMax[back] === a.bboxGlyphXMin[back] && a.italic[back])
                back--;
            if (a.bboxGlyphXMax[back] > a.clusterAdvanceX[back])
                a.clusterAdvanceX[back] = a.bboxGlyphXMax[back];
        }
        a.clusterAdvanceX[i] = a.clusterAdvanceX[i] + a.hspacingScaled[i];
    }
}
// get_outline_glyph
/** @frameLoop */
function loadOutline(a, program, scale, outlines, g) {
    const drawing = a.drawingTextId[g];
    let ol;
    let sx;
    let sy;
    let offsetY = 0;
    let asc;
    let desc;
    if (drawing >= 0) {
        // frame-loop-ignore: returns the interned string, nothing is built
        ol = outlines.getDrawing(program.getString(drawing));
        if (!ol.valid)
            return;
        // lshiftwrapi(1, drawing_scale - 1)
        const scaleBase = 1 << ((a.drawingScale[g] - 1) & 31);
        const w = scaleBase > 0 ? 1 / scaleBase : 0;
        sx = (a.scaleX[g] * w * scale.screenScaleX) / scale.parScaleX;
        sy = a.scaleY[g] * w * scale.screenScaleY;
        desc = 64 * a.drawingPbo[g];
        asc = ol.asc - desc;
        offsetY = -asc * sy;
    }
    else {
        const set = a.fontSets[g];
        const face = a.faceIndex[g];
        const record = set?.records[face];
        const charmap = set?.charmaps[face];
        if (!set || !record || !charmap)
            return;
        // ass_font_get_glyph emboldens and slants from the font description, not the glyph's \b \i.
        ol = outlines.getGlyph(record.uid, charmap.face, a.fontSize[g], face, a.glyphIndex[g], set.desc.bold, set.desc.italic, a.flags[g]);
        if (!ol.valid)
            return;
        sx = a.scaleX[g];
        sy = a.scaleY[g];
        asc = ol.asc;
        desc = ol.desc;
    }
    a.outlines[g] = ol;
    a.transformScaleX[g] = sx;
    a.transformScaleY[g] = sy;
    a.transformOffsetY[g] = offsetY;
    a.bboxGlyphXMin[g] = lrint(ol.cbox.xMin * sx);
    a.bboxGlyphYMin[g] = lrint(ol.cbox.yMin * sy + offsetY);
    a.bboxGlyphXMax[g] = lrint(ol.cbox.xMax * sx);
    a.bboxGlyphYMax[g] = lrint(ol.cbox.yMax * sy + offsetY);
    if (drawing >= 0) {
        const advance = lrint(ol.advance * sx);
        a.advanceX[g] = advance;
        a.clusterAdvanceX[g] = advance;
        a.advanceY[g] = 0;
        a.clusterAdvanceY[g] = 0;
    }
    a.asc[g] = lrint(asc * sy);
    a.desc[g] = lrint(desc * sy);
}
/** @frameLoop */
export function preliminaryLayout(a) {
    const n = a.length;
    let penX = 0;
    let penY = 0;
    for (let i = 0; i < n; i++) {
        let x = penX;
        let y = penY;
        for (let g = i; g >= 0; g = a.next[g]) {
            a.posX[g] = x;
            a.posY[g] = y;
            x += a.advanceX[g];
            y += a.advanceY[g];
        }
        penX += a.clusterAdvanceX[i];
        penY += a.clusterAdvanceY[i];
    }
}
