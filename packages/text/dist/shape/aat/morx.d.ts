import { type Buffer } from '../buffer.js';
import type { ShapeFont } from '../font.js';
import type { AatMap } from './map.js';
import { ExtendedStateTable, LegacyStateTable } from './state-table.js';
type StateMachine = ExtendedStateTable | LegacyStateTable;
/** A morx or mort subtable with the offsets its kind reads, absolute in the font. */
declare class MorxSubtable {
    readonly chainIndex: number;
    /** True for a mort subtable. */
    readonly legacy: boolean;
    readonly coverage: number;
    readonly subFeatureFlags: number;
    readonly type: number;
    /** Undefined when the subtable cannot be read; it is skipped then. */
    readonly machine: StateMachine | undefined;
    readonly readable: boolean;
    readonly body: number;
    readonly end: number;
    /** Contextual: substitution offsets. Ligature: actions. Insertion: glyphs. */
    readonly extra0: number;
    /** Ligature: components and ligatures. */
    readonly extra1: number;
    readonly extra2: number;
    /** Per class, whether it can leave the start state or act there (collect_initial_glyphs). */
    readonly initialClasses: Uint8Array;
    constructor(view: DataView, legacy: boolean, chainIndex: number, offset: number, length: number);
}
/** The morx subtables of a font, read once. */
export declare class MorxTable {
    readonly subtables: MorxSubtable[];
    constructor(font: ShapeFont);
}
/** Driver state for applying morx to one buffer (hb_aat_apply_context_t). */
export declare class MorxApplier {
    private readonly font;
    private readonly view;
    private readonly table;
    private b;
    private hasGlyphClasses;
    private rangeFlags;
    private subtableFlags;
    private current;
    private reversed;
    private markSet;
    private mark;
    private start;
    private end;
    private matchLength;
    private readonly matchPositions;
    constructor(font: ShapeFont, table: MorxTable);
    /** Chain::apply for every chain, in order. */
    apply(b: Buffer, map: AatMap): void;
    private reverse;
    /** True when a glyph in the buffer can make the subtable act (buffer_intersects_machine). */
    private intersects;
    private lookup;
    /** The range holding `cluster`, starting from the previous glyph's range (range_for_cluster). */
    private rangeFor;
    private setGlyphProps;
    private markDeleted;
    private outputGlyph;
    private replaceGlyph;
    private deleteGlyph;
    private replaceGlyphInplace;
    private applyNoncontextual;
    private classOf;
    /** True when no end-of-text action can fire from `state` (condition 3 below). */
    private eotSafe;
    private drive;
    private transition;
    private rearrange;
    /** Substitution from lookup `index` of the subtable's list, or -1 (ContextualSubtable::lookup). */
    private contextualLookup;
    /** mort substitution at a signed word offset from the subtable start; -1 for none or glyph 0. */
    private legacySubstitution;
    private substitution;
    private contextual;
    private insertGlyphs;
    private insert;
    private ligate;
}
export {};
