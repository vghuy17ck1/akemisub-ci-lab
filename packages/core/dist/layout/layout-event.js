// One event from tag state to positioned glyphs, in the order of libass ass_render.c
// ass_render_event.
import { BIDI_AUTO, BIDI_LTR, lrint } from '@akemisub/text';
import { evaluateEvent } from '../ass/tags/evaluator.js';
import { ASS_OVERRIDE_BIT_SELECTIVE_FONT_SCALE, eventStyles } from '../ass/tags/style-override.js';
import { OutlineCache } from '../geometry/outline-cache.js';
import { FontSetCache, ShaperFontCache } from './font-cache.js';
import { preliminaryLayout, retrieveGlyphs } from './glyphs.js';
import { processKaraoke } from './karaoke.js';
import { alignLines, applyBaselineShear, computeStringBbox, reorderText } from './lines.js';
import { eventBox, placeEvent, rotationShifts, screenPositions, } from './placement.js';
import { findShapeRuns, resolveBidiLevels, shapeText, splitStyleRuns } from './runs.js';
import { ShapeCache } from './shape-cache.js';
import { isSingleDrawing, measureSingleDrawing, placeSingleDrawing, resolveSingleDrawing, } from './single-drawing.js';
import { wrapLines } from './wrap.js';
/** What layout keeps for one track: the track, its fonts and caches. */
export class LayoutContext {
    track;
    program;
    fonts;
    shapers;
    fontSets = new FontSetCache();
    shaperFonts = new ShaperFontCache();
    shapeCache = new ShapeCache();
    outlines;
    language;
    /** Fallback language id per event, see `eventLanguages`. */
    eventLanguage;
    kerning;
    /** ASS_FEATURE_BIDI_BRACKETS and ASS_FEATURE_WHOLE_TEXT_LAYOUT. */
    bidiBrackets = false;
    wholeTextLayout = false;
    /** Lays out an event that is one drawing without the text stages. Off only to compare the two. */
    singleDrawingLayout = true;
    constructor(track, program, fonts, shapers, outlines = new OutlineCache()) {
        this.track = track;
        this.program = program;
        this.fonts = fonts;
        this.shapers = shapers;
        this.outlines = outlines;
        this.language = track.info.language ?? '';
        this.eventLanguage = new Uint8Array(track.events.count);
        this.kerning = track.info.kerning !== 0;
    }
    /** Drops cached faces, for when font data arrived or was evicted. */
    clearFonts() {
        this.fontSets.clear();
        this.shaperFonts.clear();
        this.shapeCache.clear();
        this.outlines.clear();
    }
}
/**
 * Lays out event `eventIndex` at `timeMs` into `a` and its screen box into `out`. False when
 * libass renders nothing for it: no glyphs, or a font that cannot be loaded.
 *
 * @frameLoop
 */
export function layoutEvent(ctx, scale, eventIndex, timeMs, a, out) {
    if (!layoutText(ctx, scale, eventIndex, timeMs, a))
        return false;
    placeEventImages(ctx, scale, eventIndex, a, out);
    return true;
}
/**
 * The part of `layoutEvent` before the event gets its place on the screen. `a` then holds the
 * glyphs at their positions in the text. Time matters in here only through tags.
 *
 * @frameLoop
 */
export function layoutText(ctx, scale, eventIndex, timeMs, a) {
    const ev = a.evalBuf;
    // frame-loop-ignore: tokenizes the event the first time it is drawn
    ctx.program.ensureEvent(eventIndex);
    a.fitEvent(ctx.program, eventIndex);
    const n = evaluateEvent(ctx.program, eventIndex, timeMs, scale.layoutRes, ev);
    a.length = 0;
    a.totalGlyphs = 0;
    if (n <= 0)
        return false;
    scale.initEventScales(ev.explicit, !ev.explicit || !(ctx.program.selectiveOverrides & ASS_OVERRIDE_BIT_SELECTIVE_FONT_SCALE));
    if (!loadGlyphs(ctx, scale, a, n, ctx.eventLanguage[eventIndex]))
        return false;
    a.length = n;
    a.totalGlyphs = n;
    // ass_resolve_base_direction: \fe-1 lays out the whole text with automatic direction.
    a.baseDirection = ev.fontEncoding === -1 ? BIDI_AUTO : BIDI_LTR;
    a.wholeTextExplicit = ctx.wholeTextLayout;
    a.wholeText = ctx.wholeTextLayout || a.baseDirection === BIDI_AUTO;
    const single = ctx.singleDrawingLayout && isSingleDrawing(a);
    if (single) {
        resolveSingleDrawing(a);
    }
    else {
        splitStyleRuns(a);
        findShapeRuns(a);
        resolveBidiLevels(a, ctx.bidiBrackets);
        if (!shapeText(a, ctx.shapers, ctx.shaperFonts, ctx.shapeCache, ctx.language, ctx.kerning))
            return false;
    }
    retrieveGlyphs(a, ctx.program, scale, ctx.outlines);
    if (!single)
        preliminaryLayout(a);
    const track = ctx.track;
    const style = ev.styleIndex;
    const em = track.events.marginL[eventIndex];
    const er = track.events.marginR[eventIndex];
    const mv = track.events.marginV[eventIndex];
    const styles = eventStyles(ctx.program, ev.explicit);
    a.marginL = em ? em : styles.marginL[style];
    a.marginR = er ? er : styles.marginR[style];
    a.marginV = mv ? mv : styles.marginV[style];
    const maxTextWidth = scale.x2scrRight(ev.explicit, scale.playResX - a.marginR) -
        scale.x2scrLeft(ev.explicit, a.marginL);
    if (single) {
        measureSingleDrawing(a, scale);
        placeSingleDrawing(a, ev.evtType, ev.alignment, ev.justify, maxTextWidth);
        return true;
    }
    wrapLines(a, scale, ev.wrapStyle, maxTextWidth);
    processKaraoke(a, timeMs - track.events.start[eventIndex]);
    reorderText(a, scale.lineSpacing);
    alignLines(a, ev.evtType, ev.alignment, ev.justify, maxTextWidth);
    computeStringBbox(a);
    applyBaselineShear(a);
    return true;
}
/**
 * The font lookups of `layoutEvent` alone, in its order: the sets, the faces they add and what
 * they report, and the shaper's once-per-script warning.
 *
 * @frameLoop
 */
export function resolveEventFonts(ctx, scale, eventIndex, timeMs, a) {
    const ev = a.evalBuf;
    // frame-loop-ignore: tokenizes the event the first time it is drawn
    ctx.program.ensureEvent(eventIndex);
    a.fitEvent(ctx.program, eventIndex);
    const n = evaluateEvent(ctx.program, eventIndex, timeMs, scale.layoutRes, ev);
    a.length = 0;
    a.totalGlyphs = 0;
    if (n <= 0)
        return;
    scale.initEventScales(ev.explicit, true);
    if (!loadGlyphs(ctx, scale, a, n, ctx.eventLanguage[eventIndex]))
        return;
    a.length = n;
    a.totalGlyphs = n;
    a.wholeText = ctx.wholeTextLayout || ev.fontEncoding === -1;
    if (ctx.singleDrawingLayout && isSingleDrawing(a))
        return;
    splitStyleRuns(a);
    findShapeRuns(a);
    for (let i = 0; i < n; i++) {
        // frame-loop-ignore: allocates only for the first report of an unverified script
        if (a.drawingTextId[i] < 0)
            ctx.shapers.shaperFor(a.script[i]);
    }
}
/**
 * The rest of `layoutEvent`: where the text sits on the screen, the screen position of every glyph
 * and the box of the event. The glyph positions of `layoutText` become screen positions in place.
 *
 * @frameLoop
 */
export function placeEventImages(ctx, scale, eventIndex, a, out) {
    placeEvent(a, scale);
    rotationShifts(a, scale);
    screenPositions(a, scale);
    const events = ctx.track.events;
    out.eventIndex = eventIndex;
    out.layer = events.layer[eventIndex];
    out.readOrder = events.readOrder[eventIndex];
    eventBox(a, scale, out);
}
// parse_events: reset each glyph and apply fix_glyph_scaling. The tag state is shared with the eval
// buffer, see EventLayoutArena.
/** @frameLoop */
function loadGlyphs(ctx, scale, a, n, language) {
    const ev = a.evalBuf;
    for (let i = 0; i < n; i++) {
        const set = ctx.fontSets.get(ctx.fonts, ctx.program, ev.fontFamilyId[i], ev.fontBold[i], ev.fontItalic[i], ev.fontVertical[i], language);
        if (!set)
            return false;
        a.fontSets[i] = set;
        a.symbol[i] = ev.symbol[i];
        a.skip[i] = 0;
        a.trimmed[i] = 0;
        a.linebreak[i] = 0;
        a.startsNewRun[i] = 0;
        a.next[i] = -1;
        a.glyphIndex[i] = 0;
        a.faceIndex[i] = 0;
        a.posX[i] = 0;
        a.posY[i] = 0;
        a.offsetX[i] = 0;
        a.offsetY[i] = 0;
        a.advanceX[i] = 0;
        a.advanceY[i] = 0;
        a.clusterAdvanceX[i] = 0;
        a.clusterAdvanceY[i] = 0;
        a.shiftX[i] = 0;
        a.shiftY[i] = 0;
        a.clearOutline(i);
        // VSFilter: font glyphs use PlayResY scaling in both directions.
        let fontSize = Math.abs(ev.fontSize[i] * scale.screenScaleY);
        let sx = ev.scaleX[i];
        let sy = ev.scaleY[i];
        let scaleFix = 1;
        let hspacingScaled = 0;
        if (a.drawingTextId[i] < 0) {
            hspacingScaled = lrint(((a.hspacing[i] * scale.screenScaleX) / scale.parScaleX) * sx * 64);
            // fix_glyph_scaling with hinting off: outlines at size 256, the rest in the scale.
            if (fontSize) {
                const mul = fontSize / 256;
                scaleFix = 1 / mul;
                sx *= mul;
                sy *= mul;
                fontSize = 256;
            }
        }
        a.fontSize[i] = fontSize;
        a.scaleX[i] = sx;
        a.scaleY[i] = sy;
        a.scaleFix[i] = scaleFix;
        a.hspacingScaled[i] = hspacingScaled;
    }
    return true;
}
