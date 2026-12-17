import type { AssTrack } from '../ass/model.js';
import type { AssTagProgram } from '../ass/tags/tokenizer.js';
import type { FontSets } from '../fonts/font-set.js';
import { OutlineCache } from '../geometry/outline-cache.js';
import type { ShaperRouter } from '../shaping/shaper-router.js';
import type { EventLayoutArena } from './arena.js';
import { FontSetCache, ShaperFontCache } from './font-cache.js';
import { type EventPlacement } from './placement.js';
import type { FrameScaleState } from './scale.js';
import { ShapeCache } from './shape-cache.js';
/** What layout keeps for one track: the track, its fonts and caches. */
export declare class LayoutContext {
    readonly track: AssTrack;
    readonly program: AssTagProgram;
    readonly fonts: FontSets;
    readonly shapers: ShaperRouter;
    readonly fontSets: FontSetCache;
    readonly shaperFonts: ShaperFontCache;
    readonly shapeCache: ShapeCache;
    readonly outlines: OutlineCache;
    readonly language: string;
    /** Fallback language id per event, see `eventLanguages`. */
    eventLanguage: Uint8Array;
    readonly kerning: boolean;
    /** ASS_FEATURE_BIDI_BRACKETS and ASS_FEATURE_WHOLE_TEXT_LAYOUT. */
    bidiBrackets: boolean;
    wholeTextLayout: boolean;
    /** Lays out an event that is one drawing without the text stages. Off only to compare the two. */
    singleDrawingLayout: boolean;
    constructor(track: AssTrack, program: AssTagProgram, fonts: FontSets, shapers: ShaperRouter, outlines?: OutlineCache);
    /** Drops cached faces, for when font data arrived or was evicted. */
    clearFonts(): void;
}
/**
 * Lays out event `eventIndex` at `timeMs` into `a` and its screen box into `out`. False when
 * libass renders nothing for it: no glyphs, or a font that cannot be loaded.
 *
 * @frameLoop
 */
export declare function layoutEvent(ctx: LayoutContext, scale: FrameScaleState, eventIndex: number, timeMs: number, a: EventLayoutArena, out: EventPlacement): boolean;
/**
 * The part of `layoutEvent` before the event gets its place on the screen. `a` then holds the
 * glyphs at their positions in the text. Time matters in here only through tags.
 *
 * @frameLoop
 */
export declare function layoutText(ctx: LayoutContext, scale: FrameScaleState, eventIndex: number, timeMs: number, a: EventLayoutArena): boolean;
/**
 * The font lookups of `layoutEvent` alone, in its order: the sets, the faces they add and what
 * they report, and the shaper's once-per-script warning.
 *
 * @frameLoop
 */
export declare function resolveEventFonts(ctx: LayoutContext, scale: FrameScaleState, eventIndex: number, timeMs: number, a: EventLayoutArena): void;
/**
 * The rest of `layoutEvent`: where the text sits on the screen, the screen position of every glyph
 * and the box of the event. The glyph positions of `layoutText` become screen positions in place.
 *
 * @frameLoop
 */
export declare function placeEventImages(ctx: LayoutContext, scale: FrameScaleState, eventIndex: number, a: EventLayoutArena, out: EventPlacement): void;
