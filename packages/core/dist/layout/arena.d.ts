import { BidiResolver, GlyphRunBuffer, ShapeRun } from '@akemisub/text';
import { AssEvalBuffer } from '../ass/tags/state.js';
import type { AssTagProgram } from '../ass/tags/tokenizer.js';
import type { FontSet } from '../fonts/font-set.js';
import type { CachedOutline } from '../geometry/outline-cache.js';
export declare class EventLayoutArena {
    private static readonly START_GLYPHS;
    capacity: number;
    lineCapacity: number;
    length: number;
    totalGlyphs: number;
    nLines: number;
    height: number;
    borderTop: number;
    borderBottom: number;
    /** text_info->border_x, the widest scaled border. */
    textBorderX: number;
    /** Whole-text layout (ASS_FEATURE_WHOLE_TEXT_LAYOUT or \fe-1). */
    wholeText: boolean;
    /** Only ASS_FEATURE_WHOLE_TEXT_LAYOUT, which is what apply_baseline_shear reads. */
    wholeTextExplicit: boolean;
    baseDirection: number;
    bboxXMin: number;
    bboxYMin: number;
    bboxXMax: number;
    bboxYMax: number;
    deviceX: number;
    deviceY: number;
    clipX0: number;
    clipY0: number;
    clipX1: number;
    clipY1: number;
    marginL: number;
    marginR: number;
    marginV: number;
    symbol: Uint32Array;
    skip: Uint8Array;
    trimmed: Uint8Array;
    linebreak: Uint8Array;
    startsNewRun: Uint8Array;
    shapeRunId: Int32Array;
    next: Int32Array;
    script: Uint32Array;
    faceIndex: Int32Array;
    glyphIndex: Int32Array;
    fontFamilyId: Int32Array;
    fontVertical: Uint8Array;
    fontSize: Float64Array;
    drawingTextId: Int32Array;
    drawingScale: Int32Array;
    drawingPbo: Int32Array;
    posX: Int32Array;
    posY: Int32Array;
    offsetX: Int32Array;
    offsetY: Int32Array;
    advanceX: Int32Array;
    advanceY: Int32Array;
    clusterAdvanceX: Int32Array;
    clusterAdvanceY: Int32Array;
    shiftX: Int32Array;
    shiftY: Int32Array;
    bboxGlyphXMin: Int32Array;
    bboxGlyphYMin: Int32Array;
    bboxGlyphXMax: Int32Array;
    bboxGlyphYMax: Int32Array;
    asc: Int32Array;
    desc: Int32Array;
    transformScaleX: Float64Array;
    transformScaleY: Float64Array;
    transformOffsetY: Float64Array;
    c0: Uint32Array;
    c1: Uint32Array;
    c2: Uint32Array;
    c3: Uint32Array;
    effectType: Int32Array;
    effectTiming: Int32Array;
    effectSkipTiming: Int32Array;
    resetEffect: Uint8Array;
    be: Int32Array;
    blur: Float64Array;
    shadowX: Float64Array;
    shadowY: Float64Array;
    scaleX: Float64Array;
    scaleY: Float64Array;
    scaleFix: Float64Array;
    borderStyle: Int32Array;
    borderX: Float64Array;
    borderY: Float64Array;
    hspacing: Float64Array;
    hspacingScaled: Int32Array;
    bold: Uint32Array;
    italic: Uint32Array;
    flags: Int32Array;
    frx: Float64Array;
    fry: Float64Array;
    frz: Float64Array;
    fax: Float64Array;
    fay: Float64Array;
    fade: Int32Array;
    fontSets: (FontSet | undefined)[];
    outlines: (CachedOutline | undefined)[];
    /** Embedding levels before L1, as libass shapes with them. */
    bidiLevels: Uint8Array;
    /** Visual order: cmap[v] is the logical glyph shown at visual position v. */
    cmap: Int32Array;
    /** Resolved base level of each BiDi paragraph, for whole-text layout. */
    paragraphLevels: Uint8Array;
    lineAsc: Float64Array;
    lineDesc: Float64Array;
    readonly evalBuf: AssEvalBuffer;
    readonly bidi: BidiResolver;
    readonly shapeRun: ShapeRun;
    readonly runBuf: GlyphRunBuffer;
    static forProgram(program: AssTagProgram): EventLayoutArena;
    constructor(maxGlyphs: number, initialLines?: number);
    /**
     * Makes room for the glyphs of a tokenized event, before it is evaluated.
     *
     * @frameLoop
     */
    fitEvent(program: AssTagProgram, event: number): void;
    /**
     * Room for one more cluster glyph. Grows the per-glyph arrays the first time an event's clusters
     * need more glyphs than it has characters; the event keeps that capacity afterwards.
     *
     * @frameLoop
     */
    addClusterGlyph(): number;
    /** @frameLoop */
    ensureLines(count: number): void;
    /**
     * Copies glyph `src` into `dst`, as libass copies the last glyph of a cluster.
     *
     * @frameLoop
     */
    copyGlyph(dst: number, src: number): void;
    /**
     * Resets what get_outline_glyph fills, for glyphs whose outline fails to load.
     *
     * @frameLoop
     */
    clearOutline(g: number): void;
    private grow;
    private static growU8;
    private static growI32;
    private static growU32;
    private static growF64;
}
