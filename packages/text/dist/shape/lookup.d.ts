import { type FontError } from '../errors.js';
import { type LayoutHeader } from '../layout.js';
import { ApplyContext } from './apply.js';
import type { Buffer } from './buffer.js';
import type { ShapeFont } from './font.js';
import { type TableIndex } from './map.js';
import type { ShapePlan } from './plan.js';
import { SetDigest } from './set-digest.js';
/** A lookup with its subtables resolved through extensions and their coverage digests. */
declare class CachedLookup {
    props: number;
    reverse: boolean;
    count: number;
    /** Set when applying the lookup read outside the font; it is then skipped. */
    disabled: boolean;
    readonly digest: SetDigest;
    readonly offsets: Int32Array;
    readonly coverages: Int32Array;
    readonly types: Uint8Array;
    readonly digests: SetDigest[];
    constructor(capacity: number);
}
/** The lookups of one GSUB or GPOS table, built on first use. */
export declare class LookupTable {
    readonly table: TableIndex;
    private readonly view;
    private readonly header;
    private readonly cache;
    private readonly lookupTotal;
    private readonly errors;
    /** Lookups and subtables that cannot be read are left out and reported in `errors`. */
    constructor(table: TableIndex, view: DataView, header: LayoutHeader, errors: FontError[]);
    get(index: number): CachedLookup | undefined;
    private build;
    report(message: string): void;
    /** Whether lookup `index` would substitute `glyphs[0..count)` (HarfBuzz would_apply). */
    wouldApply(index: number, glyphs: ArrayLike<number>, count: number, zeroContext: boolean): boolean;
    /** Applies a lookup's first matching subtable at the current glyph. */
    apply(ctx: ApplyContext, lookup: CachedLookup): boolean;
    /** Entry for lookups called from contextual rules. */
    readonly applyNested: (ctx: ApplyContext, index: number) => boolean;
}
/** One table of a font ready to run: its lookups and the apply context. */
export declare class TableApplier {
    readonly lookups: LookupTable;
    readonly ctx: ApplyContext;
    private readonly font;
    constructor(table: TableIndex, font: ShapeFont, header: LayoutHeader, buffer: Buffer);
    /** Runs one lookup over the whole buffer (apply_string). */
    applyString(lookup: CachedLookup, index: number): void;
    private applyForward;
    private applyBackward;
}
/**
 * Runs every stage of one table: its lookups, then its pause. `applier` is undefined when the
 * font lacks the table; pauses still run.
 */
export declare function applyLayoutTable(plan: ShapePlan, font: ShapeFont, table: TableIndex, applier: TableApplier | undefined, buffer: Buffer): void;
/** Sets GDEF glyph classes, clears ligature state and fills the buffer digest. */
export declare function substituteStart(font: ShapeFont, buffer: Buffer): void;
export {};
