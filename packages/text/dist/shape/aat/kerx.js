// Extended kerning (kerx), formats 0, 1, 2, 4 and 6, with ankr anchors for format 4. Ported from
// HarfRust harfrust/src/aat/kerx.rs (e55117d) and read-fonts tables/kerx.rs and tables/ankr.rs.
// HarfRust's per-subtable caches are not ported: pairs not covered by a subtable read as no
// kerning, the safe-to-break checks run on the fly, and a subtable no glyph of the buffer can
// start is walked anyway, which changes only the work budget.
import { aatLookup, readKerxSubtables } from '../../aat.js';
import { tag } from '../../tag.js';
import { ATTACH_TYPE_MARK, isBackward, isHorizontal, SCRATCH_HAS_GPOS_ATTACHMENT, } from '../buffer.js';
import { attachAllInChain, kernGlyph, kernPairs, satAdd } from './kern.js';
import { CLASS_END_OF_TEXT, ExtendedStateTable, isLookup, START_OF_TEXT } from './state-table.js';
const COVERAGE_VERTICAL = 0x80000000;
const COVERAGE_CROSS_STREAM = 0x40000000;
const COVERAGE_PROCESS_BACKWARD = 0x10000000;
const NO_ACTION = 0xffff;
const subtableCache = new WeakMap();
/** The font's kerx subtables; empty when it has none or the table is unreadable. */
export function kerxSubtables(font) {
    let list = subtableCache.get(font);
    if (list === undefined) {
        list = [];
        const t = tag('kerx');
        const offset = font.face.tableOffset(t);
        if (offset >= 0) {
            try {
                list = readKerxSubtables(font.view, offset, font.face.tableLength(t));
            }
            catch {
                list = [];
            }
        }
        subtableCache.set(font, list);
    }
    return list;
}
function format0(view, sub) {
    const end = sub.offset + sub.length;
    const pairs = sub.body + 16;
    if (pairs > end)
        return undefined;
    const count = view.getUint32(sub.body);
    if (pairs + count * 6 > end)
        return undefined;
    return (left, right) => {
        if (left > 0xffff || right > 0xffff)
            return 0;
        const key = left * 65536 + right;
        let lo = 0;
        let hi = count - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >>> 1;
            const p = pairs + mid * 6;
            const k = view.getUint16(p) * 65536 + view.getUint16(p + 2);
            if (k < key)
                lo = mid + 1;
            else if (k > key)
                hi = mid - 1;
            else
                return tuple(view, sub, view.getInt16(p + 4));
        }
        return 0;
    };
}
/** kerx tuple kerning without the variation part: the value points at an FWORD array. */
function tuple(view, sub, value) {
    if (sub.tupleCount === 0)
        return value;
    const p = sub.body + value;
    return value >= 0 && p + 2 <= sub.offset + sub.length ? view.getInt16(p) : 0;
}
/** An offset field counted from the start of the subtable, as an absolute offset. */
function fromSubtable(view, sub, at) {
    const rel = view.getUint32(at);
    return rel < 12 ? undefined : sub.offset + rel;
}
function format2(view, sub) {
    const end = sub.offset + sub.length;
    if (sub.body + 16 > end)
        return undefined;
    const left = fromSubtable(view, sub, sub.body + 4);
    const right = fromSubtable(view, sub, sub.body + 8);
    const array = fromSubtable(view, sub, sub.body + 12);
    if (left === undefined || right === undefined || array === undefined)
        return undefined;
    if (!isLookup(view, left, end) || !isLookup(view, right, end) || array > end)
        return undefined;
    return (l, r) => {
        if (l > 0xffff || r > 0xffff)
            return 0;
        // Both glyphs have to be covered by their class tables.
        const lv = aatLookup(view, left, end, l, 2);
        const rv = aatLookup(view, right, end, r, 2);
        if (lv < 0 || rv < 0)
            return 0;
        // Class values are byte offsets into the array.
        const p = array + ((lv + rv) >> 1) * 2;
        return p + 2 <= end ? tuple(view, sub, view.getInt16(p)) : 0;
    };
}
function format6(view, sub) {
    const end = sub.offset + sub.length;
    const hasVector = sub.tupleCount !== 0;
    if (sub.body + (hasVector ? 24 : 20) > end)
        return undefined;
    const long = (view.getUint32(sub.body) & 1) !== 0;
    const rows = fromSubtable(view, sub, sub.body + 8);
    const columns = fromSubtable(view, sub, sub.body + 12);
    const array = fromSubtable(view, sub, sub.body + 16);
    const vector = hasVector ? fromSubtable(view, sub, sub.body + 20) : 0;
    if (rows === undefined || columns === undefined || array === undefined)
        return undefined;
    if (vector === undefined || !isLookup(view, rows, end) || !isLookup(view, columns, end))
        return undefined;
    if (array > end || vector > end)
        return undefined;
    const size = long ? 4 : 2;
    return (l, r) => {
        if (l > 0xffff || r > 0xffff)
            return 0;
        // A glyph the lookup does not cover reads as index 0.
        const row = Math.max(aatLookup(view, rows, end, l, size), 0);
        const column = Math.max(aatLookup(view, columns, end, r, size), 0);
        const p = array + (row + column) * size;
        if (p + size > end)
            return 0;
        const value = long ? view.getInt32(p) : view.getInt16(p);
        if (!hasVector)
            return value;
        const v = vector + (value >> 1) * 2;
        return value >= 0 && v + 2 <= end ? view.getInt16(v) : 0;
    };
}
/** Anchor points of a glyph from the ankr table, or none. */
class Ankr {
    view;
    start;
    end;
    constructor(view, start, end) {
        this.view = view;
        this.start = start;
        this.end = end;
    }
    static of(font) {
        const t = tag('ankr');
        const offset = font.face.tableOffset(t);
        if (offset < 0)
            return undefined;
        const length = font.face.tableLength(t);
        return length >= 12 ? new Ankr(font.view, offset, offset + length) : undefined;
    }
    /** Writes the anchor at `index` of `glyph` to out (x, y); false when there is none. */
    anchor(glyph, index, out) {
        if (glyph > 0xffff)
            return false;
        const v = this.view;
        const lookup = this.start + v.getUint32(this.start + 4);
        if (!isLookup(v, lookup, this.end))
            return false;
        const entry = aatLookup(v, lookup, this.end, glyph, 2);
        if (entry < 0)
            return false;
        const p = this.start + v.getUint32(this.start + 8) + entry;
        if (p + 4 > this.end)
            return false;
        const count = v.getUint32(p);
        const at = p + 4 + index * 4;
        if (index >= count || at + 4 > this.end)
            return false;
        out[0] = v.getInt16(at);
        out[1] = v.getInt16(at + 2);
        return true;
    }
}
/** Format 1: kerning values for the glyphs pushed on a stack of eight. */
class Driver1 {
    stack = new Int32Array(8);
    depth = 0;
    stackPos = 0;
    b;
    font;
    values;
    end;
    tupleCount;
    cross;
    kernMask;
    constructor(b, font, values, end, tupleCount, cross, kernMask) {
        this.b = b;
        this.font = font;
        this.values = values;
        this.end = end;
        this.tupleCount = tupleCount;
        this.cross = cross;
        this.kernMask = kernMask;
    }
    transition(flags, action) {
        const b = this.b;
        // CoreText ignores the kerx Reset flag.
        if ((flags & 0x8000) !== 0) {
            this.stack[this.stackPos] = b.idx;
            this.stackPos = (this.stackPos + 1) % 8;
            this.depth = Math.min(this.depth + 1, 8);
        }
        if (action === NO_ACTION || this.depth === 0)
            return;
        const view = this.font.view;
        const tuples = Math.max(this.tupleCount, 1);
        const useX = isHorizontal(b.direction) !== this.cross;
        let at = action;
        // CoreText keeps an eight-slot circular history and walks it anew for each action list.
        let cursor = this.stackPos;
        for (;;) {
            if (b.maxOps <= 0) {
                b.successful = false;
                return;
            }
            b.maxOps--;
            const p = this.values + at * 2;
            if (p + 2 > this.end)
                return;
            const v = view.getInt16(p);
            // A list ends with a single 0xFFFF, without popping a glyph.
            if (v === -1)
                return;
            if (this.values + (at + tuples - 1) * 2 + 2 > this.end)
                return;
            cursor = (cursor + 7) % 8;
            const idx = this.stack[cursor];
            at += tuples;
            if (idx >= b.len)
                continue;
            b.unsafeToBreak(idx, b.idx + 1);
            const scaled = useX ? this.font.emScaleX(v) : this.font.emScaleY(v);
            kernGlyph(b, idx, v, scaled, this.cross, this.kernMask);
        }
    }
}
/** Format 4: attaches a glyph to the marked one by anchor points or control point coordinates. */
class Driver4 {
    markSet = false;
    mark = 0;
    point = new Int32Array(2);
    markPoint = new Int32Array(2);
    b;
    font;
    type;
    actions;
    end;
    ankr;
    reversed;
    constructor(b, font, type, actions, end, ankr, reversed) {
        this.b = b;
        this.font = font;
        this.type = type;
        this.actions = actions;
        this.end = end;
        this.ankr = ankr;
        this.reversed = reversed;
    }
    transition(flags, action) {
        const b = this.b;
        const font = this.font;
        const view = font.view;
        const idx = b.idx;
        let distance = this.mark - idx;
        if (this.reversed())
            distance = -distance;
        // A distance that does not fit the chain field leaves the glyph unattached, as in GPOS.
        if (this.markSet &&
            action !== NO_ACTION &&
            idx < b.len &&
            distance >= -0x8000 &&
            distance <= 0x7fff) {
            if (this.type === 1 && this.ankr) {
                const at = this.actions + action * 4;
                if (at + 4 > this.end)
                    return;
                const markIndex = view.getUint16(at);
                const currentIndex = view.getUint16(at + 2);
                const mark = this.markPoint;
                mark[0] = 0;
                mark[1] = 0;
                this.ankr.anchor(b.glyph[this.mark], markIndex, mark);
                const current = this.point;
                current[0] = 0;
                current[1] = 0;
                this.ankr.anchor(b.glyph[idx], currentIndex, current);
                b.xOffset[idx] = satAdd(font.emScaleX(mark[0]), -font.emScaleX(current[0]));
                b.yOffset[idx] = satAdd(font.emScaleY(mark[1]), -font.emScaleY(current[1]));
            }
            else if (this.type === 2) {
                const at = this.actions + action * 8;
                if (at + 8 > this.end)
                    return;
                const markX = view.getInt16(at);
                const markY = view.getInt16(at + 2);
                const currentX = view.getInt16(at + 4);
                const currentY = view.getInt16(at + 6);
                b.xOffset[idx] = satAdd(font.emScaleX(markX), -font.emScaleX(currentX));
                b.yOffset[idx] = satAdd(font.emScaleY(markY), -font.emScaleY(currentY));
            }
            b.attachType[idx] = ATTACH_TYPE_MARK;
            b.attachChain[idx] = distance;
            b.scratchFlags |= SCRATCH_HAS_GPOS_ATTACHMENT;
        }
        if ((flags & 0x8000) !== 0) {
            this.markSet = true;
            this.mark = idx;
        }
    }
}
// Whether starting from the start state on this class would take the same quiet transition.
function wouldbeMatches(table, klass, next, advance) {
    if (!table.entry(START_OF_TEXT, klass))
        return false;
    return (table.view.getUint16(table.payload) === NO_ACTION &&
        table.newState === next &&
        ((table.flags & 0x4000) === 0) === advance);
}
/** Runs an extended state machine over the buffer. */
function runMachine(b, table, driver) {
    let state = START_OF_TEXT;
    b.idx = 0;
    // True when no end-of-text action can fire after this state.
    const endSafe = (s) => !table.entry(s, CLASS_END_OF_TEXT) || table.view.getUint16(table.payload) === NO_ACTION;
    for (;;) {
        const klass = b.idx < b.len ? table.classOf(b.glyph[b.idx]) : CLASS_END_OF_TEXT;
        if (!table.entry(state, klass))
            break;
        const next = table.newState;
        const flags = table.flags;
        const action = table.view.getUint16(table.payload);
        const actionable = action !== NO_ACTION;
        const advance = (flags & 0x4000) === 0;
        // The wouldbe lookup overwrites the entry, so it comes after its fields were read.
        const safeToBreak = !actionable &&
            (state === START_OF_TEXT ||
                (!advance && next === START_OF_TEXT) ||
                wouldbeMatches(table, klass, next, advance)) &&
            endSafe(state);
        if (!safeToBreak && b.backtrackLen() > 0 && b.idx < b.len)
            b.unsafeToBreakFromOutbuffer(b.backtrackLen() - 1, b.idx + 1);
        driver.transition(flags, action);
        state = next;
        if (b.idx >= b.len)
            break;
        if (advance || b.maxOps <= 0)
            b.nextGlyph();
        b.maxOps--;
    }
}
/**
 * Applies the kerx table. `ctx` is a GPOS apply context borrowed for its glyph iterator.
 *
 * @param kernMask mask of the kern feature
 * @param requestedKerning false when the user turned kerning off; state machines still run
 */
export function applyKerx(ctx, font, kernMask, requestedKerning) {
    const b = ctx.buffer;
    b.unsafeToConcat();
    const view = font.view;
    const horizontal = isHorizontal(b.direction);
    const backward = isBackward(b.direction);
    let seenCrossStream = false;
    let reversed = false;
    let ankr;
    let ankrLoaded = false;
    for (const sub of kerxSubtables(font)) {
        const vertical = (sub.coverage & COVERAGE_VERTICAL) !== 0;
        if (horizontal === vertical)
            continue;
        const cross = (sub.coverage & COVERAGE_CROSS_STREAM) !== 0;
        const end = sub.offset + sub.length;
        // Every applied subtable walks the whole buffer, so each is charged for it.
        if (!b.chargeOps(b.len))
            break;
        const reverse = ((sub.coverage & COVERAGE_PROCESS_BACKWARD) !== 0) !== backward;
        if (!seenCrossStream && cross) {
            seenCrossStream = true;
            attachAllInChain(b);
        }
        let pairs;
        let machine;
        let driver;
        switch (sub.format) {
            case 0:
                pairs = format0(view, sub);
                break;
            case 2:
                pairs = format2(view, sub);
                break;
            case 6:
                pairs = format6(view, sub);
                break;
            case 1: {
                machine = ExtendedStateTable.read(view, sub.body, end, 2);
                if (!machine || sub.body + 20 > end)
                    break;
                const values = sub.body + view.getUint32(sub.body + 16);
                if (values > end)
                    break;
                driver = new Driver1(b, font, values, end, sub.tupleCount, cross, kernMask);
                break;
            }
            case 4: {
                machine = ExtendedStateTable.read(view, sub.body, end, 2);
                if (!machine || sub.body + 20 > end)
                    break;
                const flags = view.getUint32(sub.body + 16);
                const type = flags >>> 30;
                const actions = sub.body + (flags & 0x00ffffff);
                if (type === 3 || actions > end)
                    break;
                if (!ankrLoaded) {
                    ankr = Ankr.of(font);
                    ankrLoaded = true;
                }
                driver = new Driver4(b, font, type, actions, end, ankr, () => reversed);
                break;
            }
            default:
                break;
        }
        if (pairs === undefined && driver === undefined)
            continue;
        if (reverse !== reversed) {
            b.reverse();
            reversed = !reversed;
        }
        if (pairs !== undefined) {
            if (requestedKerning)
                kernPairs(ctx, font, kernMask, cross, pairs, true);
        }
        else if (machine && driver) {
            runMachine(b, machine, driver);
        }
    }
    if (reversed)
        b.reverse();
}
