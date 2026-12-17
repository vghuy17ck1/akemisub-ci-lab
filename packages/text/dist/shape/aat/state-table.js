// AAT extended state tables, as read-fonts tables/aat.rs ExtendedStateTable reads them.
import { aatLookup } from '../../aat.js';
export const CLASS_END_OF_TEXT = 0;
export const CLASS_OUT_OF_BOUNDS = 1;
export const CLASS_DELETED_GLYPH = 2;
export const START_OF_TEXT = 0;
/** Glyph id that morx uses for a deleted glyph. */
export const DELETED_GLYPH = 0xffff;
const LOOKUP_FORMATS = [0, 2, 4, 6, 8, 10];
/** True when the AAT lookup at `offset` has a known format and a readable header. */
export function isLookup(view, offset, end) {
    return offset + 2 <= end && LOOKUP_FORMATS.includes(view.getUint16(offset));
}
/** A state machine whose entries carry `payloadSize` bytes after newState and flags. */
export class ExtendedStateTable {
    view;
    nClasses;
    classTable;
    stateArray;
    entryTable;
    /** Absolute end of the subtable; the arrays run up to it. */
    end;
    entrySize;
    /** The entry `entry` read last. */
    newState = 0;
    flags = 0;
    /** Absolute offset of the entry's payload. */
    payload = 0;
    constructor(view, start, end, payloadSize) {
        this.view = view;
        this.end = end;
        this.nClasses = view.getUint32(start);
        this.classTable = start + view.getUint32(start + 4);
        this.stateArray = start + view.getUint32(start + 8);
        this.entryTable = start + view.getUint32(start + 12);
        this.entrySize = 4 + payloadSize;
    }
    /** The table at `start`, or undefined when its header or class table cannot be read. */
    static read(view, start, end, payloadSize) {
        if (start + 16 > end)
            return undefined;
        const table = new ExtendedStateTable(view, start, end, payloadSize);
        if (!isLookup(view, table.classTable, end))
            return undefined;
        if (table.stateArray > end || table.entryTable > end)
            return undefined;
        return table;
    }
    classOf(glyph) {
        if (glyph > 0xffff)
            return CLASS_OUT_OF_BOUNDS;
        if (glyph === DELETED_GLYPH)
            return CLASS_DELETED_GLYPH;
        let value = -1;
        try {
            value = aatLookup(this.view, this.classTable, this.end, glyph, 2);
        }
        catch (e) {
            if (!(e instanceof RangeError))
                throw e;
        }
        return value < 0 ? CLASS_OUT_OF_BOUNDS : value;
    }
    /** Reads the entry for a state and class into newState, flags and payload; false if absent. */
    entry(state, klass) {
        if (klass >= this.nClasses)
            klass = CLASS_OUT_OF_BOUNDS;
        const cell = this.stateArray + (state * this.nClasses + klass) * 2;
        if (cell + 2 > this.end)
            return false;
        const p = this.entryTable + this.view.getUint16(cell) * this.entrySize;
        if (p + this.entrySize > this.end)
            return false;
        this.newState = this.view.getUint16(p);
        this.flags = this.view.getUint16(p + 2);
        this.payload = p + 4;
        return true;
    }
}
/**
 * A legacy state table (kern format 1, mort): one-byte classes and states, entries of
 * newState, flags and `payloadSize` bytes. As read-fonts StateTable, newState is converted from a byte offset into the
 * state array to a state index.
 */
export class LegacyStateTable {
    view;
    nClasses;
    /** Absolute offset of the table; every offset in it is relative to this. */
    start;
    end;
    firstGlyph;
    glyphCount;
    entrySize;
    classArray;
    stateArray;
    stateArrayOffset;
    entryTable;
    /** The entry `entry` read last. */
    newState = 0;
    flags = 0;
    /** Absolute offset of the entry's payload. */
    payload = 0;
    constructor(view, start, end, payloadSize) {
        this.view = view;
        this.entrySize = 4 + payloadSize;
        this.start = start;
        this.end = end;
        this.nClasses = view.getUint16(start);
        const classTable = start + view.getUint16(start + 2);
        this.stateArrayOffset = view.getUint16(start + 4);
        this.stateArray = start + this.stateArrayOffset;
        this.entryTable = start + view.getUint16(start + 6);
        this.firstGlyph = view.getUint16(classTable);
        this.glyphCount = view.getUint16(classTable + 2);
        this.classArray = classTable + 4;
    }
    /** The table at `start`, or undefined when its header or class table cannot be read. */
    static read(view, start, end, payloadSize = 0) {
        if (start + 8 > end || view.getUint16(start) === 0)
            return undefined;
        const classTable = start + view.getUint16(start + 2);
        if (classTable + 4 > end)
            return undefined;
        const table = new LegacyStateTable(view, start, end, payloadSize);
        if (table.classArray + table.glyphCount > end)
            return undefined;
        if (table.stateArray > end || table.entryTable > end)
            return undefined;
        return table;
    }
    classOf(glyph) {
        if (glyph === DELETED_GLYPH)
            return CLASS_DELETED_GLYPH;
        const i = glyph - this.firstGlyph;
        if (i < 0 || i >= this.glyphCount)
            return CLASS_OUT_OF_BOUNDS;
        return this.view.getUint8(this.classArray + i);
    }
    /** Reads the entry for a state and class into newState and flags; false if absent. */
    entry(state, klass) {
        if (klass >= this.nClasses)
            klass = CLASS_OUT_OF_BOUNDS;
        const cell = this.stateArray + state * this.nClasses + klass;
        if (cell + 1 > this.end)
            return false;
        const p = this.entryTable + this.view.getUint8(cell) * this.entrySize;
        if (p + this.entrySize > this.end)
            return false;
        const next = Math.trunc((this.view.getUint16(p) - this.stateArrayOffset) / this.nClasses);
        if (next < 0 || next > 0xffff)
            return false;
        this.newState = next;
        this.flags = this.view.getUint16(p + 2);
        this.payload = p + 4;
        return true;
    }
}
