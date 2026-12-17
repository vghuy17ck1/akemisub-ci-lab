import { type Gdef, type LayoutHeader } from '../layout.js';
import { type Buffer } from './buffer.js';
import type { ShapeFont } from './font.js';
import { type TableIndex } from './map.js';
export declare const MAX_NESTING_LEVEL = 64;
export declare const MAX_CONTEXT_LENGTH = 64;
export declare const LOOKUP_RIGHT_TO_LEFT = 1;
export declare const LOOKUP_IGNORE_BASE_GLYPHS = 2;
export declare const LOOKUP_IGNORE_LIGATURES = 4;
export declare const LOOKUP_IGNORE_MARKS = 8;
/** How a skipping iterator tests a glyph against the next value of its sequence. */
export declare const MATCH_ANY = 0;
export declare const MATCH_GLYPH = 1;
export declare const MATCH_CLASS = 2;
export declare const MATCH_COVERAGE = 3;
export declare const MATCH_ALWAYS = 4;
export type MatchKind = 0 | 1 | 2 | 3 | 4;
export declare const SKIP_NO = 0;
/** Glyph props for a glyph from GDEF: class bit plus the mark attachment class. */
export declare function gdefGlyphProps(gdef: Gdef | undefined, glyph: number): number;
/** False when the lookup flags tell the lookup to ignore this glyph. */
export declare function checkGlyphProperty(gdef: Gdef | undefined, glyph: number, v1: number, matchProps: number): boolean;
/** Walks glyphs a lookup may see, skipping the ones its flags ignore. */
export declare class SkippingIterator {
    idx: number;
    lookupProps: number;
    private readonly ctx;
    private readonly context;
    private len;
    private syllable;
    private kind;
    private values;
    private data;
    private ignoreZwnj;
    private ignoreZwj;
    private ignoreHidden;
    private mask;
    private perSyllable;
    constructor(ctx: ApplyContext, context: boolean);
    /** Refreshes the matcher settings from the context's current lookup. */
    update(): void;
    setMatch(kind: MatchKind, values: number, data: number): void;
    /** Starts before `start`, bounded by the buffer's current length. */
    reset(start: number): void;
    /** `reset` for walking backward over the output. */
    resetBack(start: number): void;
    /** Keeps the syllable and length from the last reset. */
    resetFast(start: number): void;
    maySkip(glyph: number, v1: number, v2: number): number;
    /** True when the lookup flags alone skip this glyph. */
    mustSkip(glyph: number, v1: number, v2: number): boolean;
    private matchInfo;
    /** Moves to the next matching glyph of the input. False on a mismatch or at the end. */
    next(): boolean;
    /** Moves to the previous matching glyph of the output. */
    prev(): boolean;
}
export declare class ApplyContext {
    readonly table: TableIndex;
    readonly view: DataView;
    readonly header: LayoutHeader;
    readonly gdef: Gdef | undefined;
    readonly font: ShapeFont;
    buffer: Buffer;
    /** Applies lookup `index` at the current position; set by the lookup dispatcher. */
    applyLookup: (ctx: ApplyContext, index: number) => boolean;
    lookupMask: number;
    perSyllable: boolean;
    lookupIndex: number;
    /** Lookup flags, with the mark filtering set in the high 16 bits. */
    lookupProps: number;
    nestingLeft: number;
    autoZwnj: boolean;
    autoZwj: boolean;
    random: boolean;
    randomState: number;
    /** Syllable given to substituted glyphs, or -1. */
    newSyllables: number;
    lastBase: number;
    lastBaseUntil: number;
    readonly input: SkippingIterator;
    readonly contextIter: SkippingIterator;
    matchPositions: Uint32Array;
    /** Outputs of `matchInput`. */
    matchEnd: number;
    totalComponentCount: number;
    /** Output of `matchBacktrack` and `matchLookahead`. */
    matchStart: number;
    lookaheadEnd: number;
    private readonly positionStack;
    constructor(table: TableIndex, view: DataView, header: LayoutHeader, gdef: Gdef | undefined, font: ShapeFont, buffer: Buffer);
    /** Per-shape reset. */
    reset(buffer: Buffer): void;
    setLookupMask(mask: number): void;
    updateMatchers(): void;
    /** Minimal standard generator, as hb_ot_apply_context_t::random_number. */
    randomNumber(): number;
    recurse(lookupIndex: number): boolean;
    private setGlyphClass;
    replaceGlyph(glyph: number): void;
    replaceGlyphInplace(glyph: number): void;
    replaceGlyphWithLigature(glyph: number, classGuess: number): void;
    outputGlyphForComponent(glyph: number, classGuess: number): void;
    /**
     * Matches `inputLen` more glyphs after the current one against the u16 values at `values`.
     * Fills `matchPositions`, `matchEnd` and `totalComponentCount`.
     */
    matchInput(inputLen: number, kind: MatchKind, values: number, data: number): boolean;
    /** Matches `count` glyphs before the current one. Sets `matchStart`. */
    matchBacktrack(count: number, kind: MatchKind, values: number, data: number): boolean;
    /** Matches `count` glyphs from `start`. Sets `lookaheadEnd`. */
    matchLookahead(count: number, kind: MatchKind, values: number, data: number, start: number): boolean;
    /**
     * Runs the nested lookups of a matched context rule: `recordCount` SequenceLookupRecords at
     * `records`, over the `inputLen + 1` matched positions.
     */
    applyNested(inputLen: number, matchEnd: number, records: number, recordCount: number): void;
    /** Replaces the `count` matched glyphs with `ligGlyph`, renumbering attached marks. */
    ligateInput(count: number, matchEnd: number, totalComponentCount: number, ligGlyph: number): void;
}
