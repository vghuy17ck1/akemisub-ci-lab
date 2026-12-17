// Per-event glyph arena, the typed-array form of libass TextInfo and GlyphInfo. Indices below
// `length` are the logical glyphs; extra glyphs of multi-glyph clusters follow them and are
// chained through `next`, like GlyphInfo.next.
import { BidiResolver, GlyphRunBuffer, ShapeRun } from '@akemisub/text';
import { AssEvalBuffer } from '../ass/tags/state.js';
import { OP_DRAWING, OP_GLYPH } from '../ass/tags/tag-table.js';
export class EventLayoutArena {
    // enough for most dialogue, so that only unusually long events grow the arena
    static START_GLYPHS = 256;
    capacity;
    lineCapacity;
    length = 0;
    totalGlyphs = 0;
    nLines = 0;
    height = 0;
    borderTop = 0;
    borderBottom = 0;
    /** text_info->border_x, the widest scaled border. */
    textBorderX = 0;
    /** Whole-text layout (ASS_FEATURE_WHOLE_TEXT_LAYOUT or \fe-1). */
    wholeText = false;
    /** Only ASS_FEATURE_WHOLE_TEXT_LAYOUT, which is what apply_baseline_shear reads. */
    wholeTextExplicit = false;
    baseDirection = 0;
    bboxXMin = 0;
    bboxYMin = 0;
    bboxXMax = 0;
    bboxYMax = 0;
    deviceX = 0;
    deviceY = 0;
    clipX0 = 0;
    clipY0 = 0;
    clipX1 = 0;
    clipY1 = 0;
    marginL = 0;
    marginR = 0;
    marginV = 0;
    symbol;
    skip;
    trimmed;
    linebreak;
    startsNewRun;
    shapeRunId;
    next;
    script;
    faceIndex;
    glyphIndex;
    fontFamilyId;
    fontVertical;
    fontSize;
    drawingTextId;
    drawingScale;
    drawingPbo;
    posX;
    posY;
    offsetX;
    offsetY;
    advanceX;
    advanceY;
    clusterAdvanceX;
    clusterAdvanceY;
    shiftX;
    shiftY;
    bboxGlyphXMin;
    bboxGlyphYMin;
    bboxGlyphXMax;
    bboxGlyphYMax;
    asc;
    desc;
    transformScaleX;
    transformScaleY;
    transformOffsetY;
    c0;
    c1;
    c2;
    c3;
    effectType;
    effectTiming;
    effectSkipTiming;
    resetEffect;
    be;
    blur;
    shadowX;
    shadowY;
    scaleX;
    scaleY;
    scaleFix;
    borderStyle;
    borderX;
    borderY;
    hspacing;
    hspacingScaled;
    bold;
    italic;
    flags;
    frx;
    fry;
    frz;
    fax;
    fay;
    fade;
    fontSets;
    outlines;
    /** Embedding levels before L1, as libass shapes with them. */
    bidiLevels;
    /** Visual order: cmap[v] is the logical glyph shown at visual position v. */
    cmap;
    /** Resolved base level of each BiDi paragraph, for whole-text layout. */
    paragraphLevels;
    lineAsc;
    lineDesc;
    evalBuf;
    bidi;
    shapeRun = new ShapeRun();
    runBuf = new GlyphRunBuffer(128);
    static forProgram(program) {
        return new EventLayoutArena(Math.min(program.maxEventGlyphs, EventLayoutArena.START_GLYPHS));
    }
    constructor(maxGlyphs, initialLines = 16) {
        const n = Math.max(maxGlyphs, 1);
        const ev = new AssEvalBuffer(n);
        this.evalBuf = ev;
        this.bidi = new BidiResolver(n);
        this.capacity = n;
        this.lineCapacity = initialLines;
        this.symbol = new Uint32Array(n);
        this.skip = new Uint8Array(n);
        this.trimmed = new Uint8Array(n);
        this.linebreak = new Uint8Array(n);
        this.startsNewRun = new Uint8Array(n);
        // glyph state that layout reads as the evaluator wrote it, shared instead of copied
        this.fontFamilyId = ev.fontFamilyId;
        this.fontVertical = ev.fontVertical;
        this.drawingTextId = ev.drawingTextId;
        this.drawingScale = ev.drawingScale;
        this.drawingPbo = ev.drawingPbo;
        this.c0 = ev.c0;
        this.c1 = ev.c1;
        this.c2 = ev.c2;
        this.c3 = ev.c3;
        this.effectType = ev.effectType;
        this.effectTiming = ev.effectTiming;
        this.effectSkipTiming = ev.effectSkipTiming;
        this.resetEffect = ev.resetEffect;
        this.be = ev.be;
        this.blur = ev.blur;
        this.shadowX = ev.shadowX;
        this.shadowY = ev.shadowY;
        this.borderStyle = ev.borderStyle;
        this.borderX = ev.borderX;
        this.borderY = ev.borderY;
        this.hspacing = ev.hspacing;
        this.bold = ev.bold;
        this.italic = ev.italic;
        this.flags = ev.flags;
        this.frx = ev.frx;
        this.fry = ev.fry;
        this.frz = ev.frz;
        this.fax = ev.fax;
        this.fay = ev.fay;
        this.fade = ev.glyphFade;
        this.shapeRunId = new Int32Array(n);
        this.next = new Int32Array(n);
        this.script = new Uint32Array(n);
        this.faceIndex = new Int32Array(n);
        this.glyphIndex = new Int32Array(n);
        this.fontSize = new Float64Array(n);
        this.posX = new Int32Array(n);
        this.posY = new Int32Array(n);
        this.offsetX = new Int32Array(n);
        this.offsetY = new Int32Array(n);
        this.advanceX = new Int32Array(n);
        this.advanceY = new Int32Array(n);
        this.clusterAdvanceX = new Int32Array(n);
        this.clusterAdvanceY = new Int32Array(n);
        this.shiftX = new Int32Array(n);
        this.shiftY = new Int32Array(n);
        this.bboxGlyphXMin = new Int32Array(n);
        this.bboxGlyphYMin = new Int32Array(n);
        this.bboxGlyphXMax = new Int32Array(n);
        this.bboxGlyphYMax = new Int32Array(n);
        this.asc = new Int32Array(n);
        this.desc = new Int32Array(n);
        this.transformScaleX = new Float64Array(n);
        this.transformScaleY = new Float64Array(n);
        this.transformOffsetY = new Float64Array(n);
        this.scaleX = new Float64Array(n);
        this.scaleY = new Float64Array(n);
        this.scaleFix = new Float64Array(n);
        this.hspacingScaled = new Int32Array(n);
        this.fontSets = new Array(n).fill(undefined);
        this.outlines = new Array(n).fill(undefined);
        this.bidiLevels = new Uint8Array(n);
        this.cmap = new Int32Array(n);
        this.paragraphLevels = new Uint8Array(n);
        this.lineAsc = new Float64Array(initialLines);
        this.lineDesc = new Float64Array(initialLines);
    }
    /**
     * Makes room for the glyphs of a tokenized event, before it is evaluated.
     *
     * @frameLoop
     */
    fitEvent(program, event) {
        const start = program.eventOpStart[event];
        const end = program.eventOpEnd[event];
        if (end - start <= this.capacity)
            return;
        const ops = program.opChunks[program.eventOpChunk[event]];
        let glyphs = 0;
        for (let ip = start; ip < end; ip++) {
            const code = ops.opCode[ip];
            if (code === OP_GLYPH || code === OP_DRAWING)
                glyphs++;
        }
        if (glyphs <= this.capacity)
            return;
        let cap = this.capacity * 2;
        while (cap < glyphs)
            cap *= 2;
        // frame-loop-ignore: grows a few times, up to the longest event shown
        this.grow(cap);
    }
    /**
     * Room for one more cluster glyph. Grows the per-glyph arrays the first time an event's clusters
     * need more glyphs than it has characters; the event keeps that capacity afterwards.
     *
     * @frameLoop
     */
    addClusterGlyph() {
        // frame-loop-ignore: grows once, the first time a cluster needs more glyphs than characters
        if (this.totalGlyphs === this.capacity)
            this.grow(this.capacity * 2);
        return this.totalGlyphs++;
    }
    /** @frameLoop */
    ensureLines(count) {
        if (count <= this.lineCapacity)
            return;
        let cap = this.lineCapacity;
        while (cap < count)
            cap *= 2;
        // frame-loop-ignore: grows once per new line count maximum
        this.lineAsc = EventLayoutArena.growF64(this.lineAsc, cap);
        // frame-loop-ignore: as above
        this.lineDesc = EventLayoutArena.growF64(this.lineDesc, cap);
        this.lineCapacity = cap;
    }
    /**
     * Copies glyph `src` into `dst`, as libass copies the last glyph of a cluster.
     *
     * @frameLoop
     */
    copyGlyph(dst, src) {
        this.symbol[dst] = this.symbol[src];
        this.skip[dst] = this.skip[src];
        this.trimmed[dst] = this.trimmed[src];
        this.linebreak[dst] = this.linebreak[src];
        this.startsNewRun[dst] = this.startsNewRun[src];
        this.shapeRunId[dst] = this.shapeRunId[src];
        this.next[dst] = -1;
        this.script[dst] = this.script[src];
        this.faceIndex[dst] = this.faceIndex[src];
        this.glyphIndex[dst] = this.glyphIndex[src];
        this.fontFamilyId[dst] = this.fontFamilyId[src];
        this.fontVertical[dst] = this.fontVertical[src];
        this.fontSize[dst] = this.fontSize[src];
        this.drawingTextId[dst] = this.drawingTextId[src];
        this.drawingScale[dst] = this.drawingScale[src];
        this.drawingPbo[dst] = this.drawingPbo[src];
        this.posX[dst] = this.posX[src];
        this.posY[dst] = this.posY[src];
        this.offsetX[dst] = this.offsetX[src];
        this.offsetY[dst] = this.offsetY[src];
        this.advanceX[dst] = this.advanceX[src];
        this.advanceY[dst] = this.advanceY[src];
        this.clusterAdvanceX[dst] = this.clusterAdvanceX[src];
        this.clusterAdvanceY[dst] = this.clusterAdvanceY[src];
        this.c0[dst] = this.c0[src];
        this.c1[dst] = this.c1[src];
        this.c2[dst] = this.c2[src];
        this.c3[dst] = this.c3[src];
        this.effectType[dst] = this.effectType[src];
        this.effectTiming[dst] = this.effectTiming[src];
        this.effectSkipTiming[dst] = this.effectSkipTiming[src];
        this.resetEffect[dst] = this.resetEffect[src];
        this.be[dst] = this.be[src];
        this.blur[dst] = this.blur[src];
        this.shadowX[dst] = this.shadowX[src];
        this.shadowY[dst] = this.shadowY[src];
        this.scaleX[dst] = this.scaleX[src];
        this.scaleY[dst] = this.scaleY[src];
        this.scaleFix[dst] = this.scaleFix[src];
        this.borderStyle[dst] = this.borderStyle[src];
        this.borderX[dst] = this.borderX[src];
        this.borderY[dst] = this.borderY[src];
        this.hspacing[dst] = this.hspacing[src];
        this.hspacingScaled[dst] = this.hspacingScaled[src];
        this.bold[dst] = this.bold[src];
        this.italic[dst] = this.italic[src];
        this.flags[dst] = this.flags[src];
        this.frx[dst] = this.frx[src];
        this.fry[dst] = this.fry[src];
        this.frz[dst] = this.frz[src];
        this.fax[dst] = this.fax[src];
        this.fay[dst] = this.fay[src];
        this.fade[dst] = this.fade[src];
        this.fontSets[dst] = this.fontSets[src];
        this.clearOutline(dst);
    }
    /**
     * Resets what get_outline_glyph fills, for glyphs whose outline fails to load.
     *
     * @frameLoop
     */
    clearOutline(g) {
        this.outlines[g] = undefined;
        this.bboxGlyphXMin[g] = 0;
        this.bboxGlyphYMin[g] = 0;
        this.bboxGlyphXMax[g] = 0;
        this.bboxGlyphYMax[g] = 0;
        this.asc[g] = 0;
        this.desc[g] = 0;
        this.transformScaleX[g] = 0;
        this.transformScaleY[g] = 0;
        this.transformOffsetY[g] = 0;
    }
    grow(cap) {
        const g8 = EventLayoutArena.growU8;
        const g32 = EventLayoutArena.growI32;
        const gu32 = EventLayoutArena.growU32;
        const gf = EventLayoutArena.growF64;
        this.symbol = gu32(this.symbol, cap);
        this.skip = g8(this.skip, cap);
        this.trimmed = g8(this.trimmed, cap);
        this.linebreak = g8(this.linebreak, cap);
        this.startsNewRun = g8(this.startsNewRun, cap);
        this.shapeRunId = g32(this.shapeRunId, cap);
        this.next = g32(this.next, cap);
        this.script = gu32(this.script, cap);
        this.faceIndex = g32(this.faceIndex, cap);
        this.glyphIndex = g32(this.glyphIndex, cap);
        this.fontFamilyId = g32(this.fontFamilyId, cap);
        this.evalBuf.fontFamilyId = this.fontFamilyId;
        this.fontVertical = g8(this.fontVertical, cap);
        this.evalBuf.fontVertical = this.fontVertical;
        this.fontSize = gf(this.fontSize, cap);
        this.drawingTextId = g32(this.drawingTextId, cap);
        this.evalBuf.drawingTextId = this.drawingTextId;
        this.drawingScale = g32(this.drawingScale, cap);
        this.evalBuf.drawingScale = this.drawingScale;
        this.drawingPbo = g32(this.drawingPbo, cap);
        this.evalBuf.drawingPbo = this.drawingPbo;
        this.posX = g32(this.posX, cap);
        this.posY = g32(this.posY, cap);
        this.offsetX = g32(this.offsetX, cap);
        this.offsetY = g32(this.offsetY, cap);
        this.advanceX = g32(this.advanceX, cap);
        this.advanceY = g32(this.advanceY, cap);
        this.clusterAdvanceX = g32(this.clusterAdvanceX, cap);
        this.clusterAdvanceY = g32(this.clusterAdvanceY, cap);
        this.shiftX = g32(this.shiftX, cap);
        this.shiftY = g32(this.shiftY, cap);
        this.bboxGlyphXMin = g32(this.bboxGlyphXMin, cap);
        this.bboxGlyphYMin = g32(this.bboxGlyphYMin, cap);
        this.bboxGlyphXMax = g32(this.bboxGlyphXMax, cap);
        this.bboxGlyphYMax = g32(this.bboxGlyphYMax, cap);
        this.asc = g32(this.asc, cap);
        this.desc = g32(this.desc, cap);
        this.transformScaleX = gf(this.transformScaleX, cap);
        this.transformScaleY = gf(this.transformScaleY, cap);
        this.transformOffsetY = gf(this.transformOffsetY, cap);
        this.c0 = gu32(this.c0, cap);
        this.evalBuf.c0 = this.c0;
        this.c1 = gu32(this.c1, cap);
        this.evalBuf.c1 = this.c1;
        this.c2 = gu32(this.c2, cap);
        this.evalBuf.c2 = this.c2;
        this.c3 = gu32(this.c3, cap);
        this.evalBuf.c3 = this.c3;
        this.effectType = g32(this.effectType, cap);
        this.evalBuf.effectType = this.effectType;
        this.effectTiming = g32(this.effectTiming, cap);
        this.evalBuf.effectTiming = this.effectTiming;
        this.effectSkipTiming = g32(this.effectSkipTiming, cap);
        this.evalBuf.effectSkipTiming = this.effectSkipTiming;
        this.resetEffect = g8(this.resetEffect, cap);
        this.evalBuf.resetEffect = this.resetEffect;
        this.be = g32(this.be, cap);
        this.evalBuf.be = this.be;
        this.blur = gf(this.blur, cap);
        this.evalBuf.blur = this.blur;
        this.shadowX = gf(this.shadowX, cap);
        this.evalBuf.shadowX = this.shadowX;
        this.shadowY = gf(this.shadowY, cap);
        this.evalBuf.shadowY = this.shadowY;
        this.scaleX = gf(this.scaleX, cap);
        this.scaleY = gf(this.scaleY, cap);
        this.scaleFix = gf(this.scaleFix, cap);
        this.borderStyle = g32(this.borderStyle, cap);
        this.evalBuf.borderStyle = this.borderStyle;
        this.borderX = gf(this.borderX, cap);
        this.evalBuf.borderX = this.borderX;
        this.borderY = gf(this.borderY, cap);
        this.evalBuf.borderY = this.borderY;
        this.hspacing = gf(this.hspacing, cap);
        this.evalBuf.hspacing = this.hspacing;
        this.hspacingScaled = g32(this.hspacingScaled, cap);
        this.bold = gu32(this.bold, cap);
        this.evalBuf.bold = this.bold;
        this.italic = gu32(this.italic, cap);
        this.evalBuf.italic = this.italic;
        this.flags = g32(this.flags, cap);
        this.evalBuf.flags = this.flags;
        this.frx = gf(this.frx, cap);
        this.evalBuf.frx = this.frx;
        this.fry = gf(this.fry, cap);
        this.evalBuf.fry = this.fry;
        this.frz = gf(this.frz, cap);
        this.evalBuf.frz = this.frz;
        this.fax = gf(this.fax, cap);
        this.evalBuf.fax = this.fax;
        this.fay = gf(this.fay, cap);
        this.evalBuf.fay = this.fay;
        this.fade = g32(this.fade, cap);
        this.evalBuf.glyphFade = this.fade;
        this.evalBuf.grow(cap);
        this.bidi.ensureCapacity(cap);
        this.bidiLevels = g8(this.bidiLevels, cap);
        this.cmap = g32(this.cmap, cap);
        this.paragraphLevels = g8(this.paragraphLevels, cap);
        for (let i = this.capacity; i < cap; i++) {
            this.fontSets.push(undefined);
            this.outlines.push(undefined);
        }
        this.capacity = cap;
    }
    static growU8(a, cap) {
        const b = new Uint8Array(cap);
        b.set(a);
        return b;
    }
    static growI32(a, cap) {
        const b = new Int32Array(cap);
        b.set(a);
        return b;
    }
    static growU32(a, cap) {
        const b = new Uint32Array(cap);
        b.set(a);
        return b;
    }
    static growF64(a, cap) {
        const b = new Float64Array(cap);
        b.set(a);
        return b;
    }
}
