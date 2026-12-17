export declare const CLASS_END_OF_TEXT = 0;
export declare const CLASS_OUT_OF_BOUNDS = 1;
export declare const CLASS_DELETED_GLYPH = 2;
export declare const START_OF_TEXT = 0;
/** Glyph id that morx uses for a deleted glyph. */
export declare const DELETED_GLYPH = 65535;
/** True when the AAT lookup at `offset` has a known format and a readable header. */
export declare function isLookup(view: DataView, offset: number, end: number): boolean;
/** A state machine whose entries carry `payloadSize` bytes after newState and flags. */
export declare class ExtendedStateTable {
    readonly view: DataView;
    readonly nClasses: number;
    readonly classTable: number;
    readonly stateArray: number;
    readonly entryTable: number;
    /** Absolute end of the subtable; the arrays run up to it. */
    readonly end: number;
    readonly entrySize: number;
    /** The entry `entry` read last. */
    newState: number;
    flags: number;
    /** Absolute offset of the entry's payload. */
    payload: number;
    private constructor();
    /** The table at `start`, or undefined when its header or class table cannot be read. */
    static read(view: DataView, start: number, end: number, payloadSize: number): ExtendedStateTable | undefined;
    classOf(glyph: number): number;
    /** Reads the entry for a state and class into newState, flags and payload; false if absent. */
    entry(state: number, klass: number): boolean;
}
/**
 * A legacy state table (kern format 1, mort): one-byte classes and states, entries of
 * newState, flags and `payloadSize` bytes. As read-fonts StateTable, newState is converted from a byte offset into the
 * state array to a state index.
 */
export declare class LegacyStateTable {
    readonly view: DataView;
    readonly nClasses: number;
    /** Absolute offset of the table; every offset in it is relative to this. */
    readonly start: number;
    readonly end: number;
    readonly firstGlyph: number;
    readonly glyphCount: number;
    private readonly entrySize;
    private readonly classArray;
    private readonly stateArray;
    private readonly stateArrayOffset;
    private readonly entryTable;
    /** The entry `entry` read last. */
    newState: number;
    flags: number;
    /** Absolute offset of the entry's payload. */
    payload: number;
    private constructor();
    /** The table at `start`, or undefined when its header or class table cannot be read. */
    static read(view: DataView, start: number, end: number, payloadSize?: number): LegacyStateTable | undefined;
    classOf(glyph: number): number;
    /** Reads the entry for a state and class into newState and flags; false if absent. */
    entry(state: number, klass: number): boolean;
}
