// AAT morx and mort substitution. Ported from HarfRust harfrust/src/aat/morx.rs and common.rs (e55117d),
// after HarfBuzz hb-aat-layout-morx-table.hh and hb-aat-layout-common.hh.
import { aatLookup } from '../../aat.js';
import { gdefGlyphProps } from '../apply.js';
import { isBackward, isVertical, SCRATCH_AAT_HAS_DELETED, withAatDeleted, } from '../buffer.js';
import { CLASS_DELETED_GLYPH, CLASS_END_OF_TEXT, DELETED_GLYPH, ExtendedStateTable, isLookup, LegacyStateTable, START_OF_TEXT, } from './state-table.js';
const REARRANGEMENT = 0;
const CONTEXTUAL = 1;
const LIGATURE = 2;
const NONCONTEXTUAL = 4;
const INSERTION = 5;
// Entry flags. SET_MARK is also rearrangement's MARK_FIRST and ligature's SET_COMPONENT.
const SET_MARK = 0x8000;
const DONT_ADVANCE = 0x4000;
const MARK_LAST = 0x2000;
const VERB = 0x000f;
const PERFORM_ACTION = 0x2000;
const CURRENT_INSERT_BEFORE = 0x0800;
const MARKED_INSERT_BEFORE = 0x0400;
const CURRENT_INSERT_COUNT = 0x03e0;
const MARKED_INSERT_COUNT = 0x001f;
const LIG_ACTION_LAST = 0x80000000;
const LIG_ACTION_STORE = 0x40000000;
const LIG_ACTION_OFFSET = 0x3fffffff;
const LIGATURE_MAX_MATCHES = 64;
const MAX_CONTEXT_LENGTH = 64;
// Two nibbles, start side and end side: move that many to the other side; 3 moves 2 and flips.
const REARRANGEMENT_MAP = [
    0x00, 0x10, 0x01, 0x11, 0x20, 0x30, 0x02, 0x03, 0x12, 0x13, 0x21, 0x31, 0x22, 0x32, 0x23, 0x33,
];
const PAYLOAD_SIZE = [0, 4, 2, 0, 0, 4];
// mort ligature entries carry the action offset in their flags.
const LEGACY_PAYLOAD_SIZE = [0, 4, 0, 0, 0, 4];
const LEGACY_ACTION_OFFSET = 0x3fff;
/** A morx or mort subtable with the offsets its kind reads, absolute in the font. */
class MorxSubtable {
    chainIndex;
    /** True for a mort subtable. */
    legacy;
    coverage;
    subFeatureFlags;
    type;
    /** Undefined when the subtable cannot be read; it is skipped then. */
    machine;
    readable;
    body;
    end;
    /** Contextual: substitution offsets. Ligature: actions. Insertion: glyphs. */
    extra0;
    /** Ligature: components and ligatures. */
    extra1;
    extra2;
    /** Per class, whether it can leave the start state or act there (collect_initial_glyphs). */
    initialClasses;
    constructor(view, legacy, chainIndex, offset, length) {
        this.chainIndex = chainIndex;
        this.legacy = legacy;
        // mort coverage moves to the morx bit positions.
        const coverage = legacy ? view.getUint16(offset + 2) : view.getUint32(offset + 4);
        this.coverage = legacy ? (coverage << 16) >>> 0 : coverage;
        this.subFeatureFlags = view.getUint32(offset + (legacy ? 4 : 8));
        this.type = coverage & 0xff;
        this.body = offset + (legacy ? 8 : 12);
        this.end = offset + length;
        const body = this.body;
        const end = this.end;
        let machine;
        let readable = false;
        let extra0 = 0;
        let extra1 = 0;
        let extra2 = 0;
        switch (this.type) {
            case NONCONTEXTUAL:
                readable = isLookup(view, body, end);
                break;
            case REARRANGEMENT:
            case CONTEXTUAL:
            case LIGATURE:
            case INSERTION: {
                const extras = this.type === LIGATURE ? 3 : this.type === REARRANGEMENT ? 0 : 1;
                if (legacy) {
                    machine = LegacyStateTable.read(view, body, end, LEGACY_PAYLOAD_SIZE[this.type]);
                    if (!machine || body + 8 + extras * 2 > end) {
                        machine = undefined;
                        break;
                    }
                    // Only insertion uses its offset; mort contextual and ligature data is addressed from
                    // the subtable start.
                    if (this.type === INSERTION)
                        extra0 = body + view.getUint16(body + 8);
                }
                else {
                    machine = ExtendedStateTable.read(view, body, end, PAYLOAD_SIZE[this.type]);
                    if (!machine || body + 16 + extras * 4 > end) {
                        machine = undefined;
                        break;
                    }
                    if (extras > 0)
                        extra0 = body + view.getUint32(body + 16);
                    if (extras > 1) {
                        extra1 = body + view.getUint32(body + 20);
                        extra2 = body + view.getUint32(body + 24);
                    }
                }
                readable = extra0 <= end && extra1 <= end && extra2 <= end;
                if (!readable)
                    machine = undefined;
                break;
            }
        }
        this.machine = machine;
        this.readable = readable;
        this.extra0 = extra0;
        this.extra1 = extra1;
        this.extra2 = extra2;
        this.initialClasses = new Uint8Array(machine ? classCount(machine) : 0);
        if (machine) {
            for (let k = 0; k < this.initialClasses.length; k++) {
                if (!machine.entry(START_OF_TEXT, k))
                    continue;
                const stays = machine.newState === START_OF_TEXT &&
                    !isActionInitiable(machine.flags) &&
                    !isActionable(this, view, machine.flags, machine.payload);
                if (!stays)
                    this.initialClasses[k] = 1;
            }
        }
    }
}
/** Columns of the state array that can hold an entry (extended_class_count). */
function classCount(machine) {
    if (machine instanceof LegacyStateTable)
        return machine.nClasses;
    const cells = Math.max(0, Math.floor((machine.end - machine.stateArray) / 2));
    return Math.min(machine.nClasses, cells, 0x10000);
}
function isActionInitiable(flags) {
    return (flags & SET_MARK) !== 0;
}
function isActionable(sub, view, flags, payload) {
    switch (sub.type) {
        case REARRANGEMENT:
            return (flags & VERB) !== 0;
        case CONTEXTUAL:
            if (sub.legacy)
                return view.getUint16(payload) !== 0 || view.getUint16(payload + 2) !== 0;
            return view.getUint16(payload) !== 0xffff || view.getUint16(payload + 2) !== 0xffff;
        case LIGATURE:
            return (flags & (sub.legacy ? LEGACY_ACTION_OFFSET : PERFORM_ACTION)) !== 0;
        case INSERTION:
            return ((flags & (CURRENT_INSERT_COUNT | MARKED_INSERT_COUNT)) !== 0 &&
                (view.getUint16(payload) !== 0xffff || view.getUint16(payload + 2) !== 0xffff));
        default:
            return false;
    }
}
/** The morx subtables of a font, read once. */
export class MorxTable {
    subtables = [];
    constructor(font) {
        const view = font.view;
        const chains = font.morx ?? [];
        for (let c = 0; c < chains.length; c++) {
            const chain = chains[c];
            if (!chain)
                continue;
            const end = chain.offset + chain.length;
            let p = chain.firstSubtable;
            const legacy = font.morxLegacy;
            for (let i = 0; i < chain.subtableCount; i++) {
                const length = legacy ? view.getUint16(p) : view.getUint32(p);
                if (length < (legacy ? 8 : 12) || p + length > end)
                    break;
                this.subtables.push(new MorxSubtable(view, legacy, c, p, length));
                p += length;
            }
        }
    }
}
/** Driver state for applying morx to one buffer (hb_aat_apply_context_t). */
export class MorxApplier {
    font;
    view;
    table;
    b;
    hasGlyphClasses = false;
    rangeFlags = [];
    subtableFlags = 0;
    current;
    reversed = false;
    // Contextual.
    markSet = false;
    mark = 0;
    // Rearrangement.
    start = 0;
    end = 0;
    // Ligature.
    matchLength = 0;
    matchPositions = new Int32Array(LIGATURE_MAX_MATCHES);
    constructor(font, table) {
        this.font = font;
        this.view = font.view;
        this.table = table;
    }
    /** Chain::apply for every chain, in order. */
    apply(b, map) {
        this.b = b;
        const gdef = this.font.gdef;
        this.hasGlyphClasses = gdef !== undefined && gdef.glyphClassDef !== 0;
        this.reversed = false;
        let lastChain = -1;
        let chainFlags;
        for (const sub of this.table.subtables) {
            if (sub.chainIndex !== lastChain) {
                // Chain boundary: restore buffer order and load this chain's flags.
                if (this.reversed)
                    this.reverse();
                lastChain = sub.chainIndex;
                chainFlags = map[sub.chainIndex];
                b.unsafeToConcat();
            }
            if (!chainFlags)
                continue;
            this.rangeFlags = chainFlags;
            if (chainFlags.length === 1 &&
                (chainFlags[0].flags & sub.subFeatureFlags) === 0)
                continue;
            const coverage = sub.coverage;
            const allDirections = (coverage & 0x20000000) !== 0;
            const vertical = (coverage & 0x80000000) !== 0;
            if (!allDirections && isVertical(b.direction) !== vertical)
                continue;
            if (!sub.readable)
                continue;
            this.subtableFlags = sub.subFeatureFlags;
            if (!this.intersects(sub))
                continue;
            // Each applied subtable walks the whole buffer; charge it to the operation budget.
            b.maxOps -= b.len;
            if (b.maxOps < 0) {
                b.successful = false;
                break;
            }
            // The buffer is in logical order; subtables can ask for the other order.
            const logical = (coverage & 0x10000000) !== 0;
            const backwards = (coverage & 0x40000000) !== 0;
            const reverse = logical ? backwards : backwards !== isBackward(b.direction);
            if (reverse !== this.reversed)
                this.reverse();
            this.current = sub;
            if (sub.type === NONCONTEXTUAL)
                this.applyNoncontextual(sub);
            else
                this.drive(sub);
        }
        if (this.reversed)
            this.reverse();
    }
    reverse() {
        this.b.reverse();
        this.reversed = !this.reversed;
    }
    /** True when a glyph in the buffer can make the subtable act (buffer_intersects_machine). */
    intersects(sub) {
        const b = this.b;
        const view = this.view;
        const numGlyphs = this.font.face.numGlyphs;
        const machine = sub.machine;
        const initial = sub.initialClasses;
        if (machine instanceof LegacyStateTable) {
            const first = machine.firstGlyph;
            const last = Math.min(first + machine.glyphCount, numGlyphs);
            for (let i = 0; i < b.len; i++) {
                const glyph = b.glyph[i];
                if (glyph === DELETED_GLYPH) {
                    if (initial[CLASS_DELETED_GLYPH] === 1)
                        return true;
                }
                else if (glyph >= first && glyph < last && initial[machine.classOf(glyph)] === 1) {
                    return true;
                }
            }
            return false;
        }
        const lookup = machine ? machine.classTable : sub.body;
        const format0 = view.getUint16(lookup) === 0;
        for (let i = 0; i < b.len; i++) {
            const glyph = b.glyph[i];
            if (glyph === DELETED_GLYPH) {
                if (machine && initial[CLASS_DELETED_GLYPH] === 1)
                    return true;
                continue;
            }
            if (glyph > 0xffff || (format0 && glyph >= numGlyphs))
                continue;
            const value = this.lookup(lookup, sub.end, glyph);
            if (value < 0)
                continue;
            if (!machine || initial[value] === 1)
                return true;
        }
        return false;
    }
    lookup(offset, end, glyph) {
        try {
            return aatLookup(this.view, offset, end, glyph, 2);
        }
        catch (e) {
            if (e instanceof RangeError)
                return -1;
            throw e;
        }
    }
    /** The range holding `cluster`, starting from the previous glyph's range (range_for_cluster). */
    rangeFor(range, cluster) {
        const ranges = this.rangeFlags;
        for (let k = 0; k < 4; k++) {
            const r = ranges[range];
            if (cluster < r.clusterFirst)
                range--;
            else if (cluster > r.clusterLast)
                range++;
            else
                return range;
        }
        let lo = 0;
        let hi = ranges.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (ranges[mid].clusterLast < cluster)
                lo = mid + 1;
            else
                hi = mid;
        }
        return lo;
    }
    setGlyphProps(v1, i, glyph) {
        if (!this.hasGlyphClasses)
            return;
        v1[i] = ((v1[i] & 0xffff0000) | gdefGlyphProps(this.font.gdef, glyph)) >>> 0;
    }
    markDeleted(v2, i) {
        this.b.scratchFlags |= SCRATCH_AAT_HAS_DELETED;
        v2[i] = withAatDeleted(v2[i]);
    }
    outputGlyph(glyph) {
        const b = this.b;
        // Insertions can emit glyphs at end of text; they take the previous output glyph's props.
        const atEnd = b.idx === b.len;
        if (atEnd) {
            const outLen = b.outLen;
            b.outputGlyph(glyph);
            if (b.outLen === outLen)
                return;
            if (glyph === DELETED_GLYPH)
                this.markDeleted(b.ovar2, b.outLen - 1);
            else
                this.setGlyphProps(b.ovar1, b.outLen - 1, glyph);
            return;
        }
        if (glyph === DELETED_GLYPH)
            this.markDeleted(b.var2, b.idx);
        else
            this.setGlyphProps(b.var1, b.idx, glyph);
        b.outputGlyph(glyph);
    }
    replaceGlyph(glyph) {
        const b = this.b;
        if (glyph === DELETED_GLYPH)
            this.markDeleted(b.var2, b.idx);
        this.setGlyphProps(b.var1, b.idx, glyph);
        b.replaceGlyph(glyph);
    }
    deleteGlyph() {
        const b = this.b;
        this.markDeleted(b.var2, b.idx);
        b.replaceGlyph(DELETED_GLYPH);
    }
    replaceGlyphInplace(i, glyph) {
        const b = this.b;
        b.glyph[i] = glyph;
        if (glyph === DELETED_GLYPH)
            this.markDeleted(b.var2, i);
        this.setGlyphProps(b.var1, i, glyph);
    }
    applyNoncontextual(sub) {
        const b = this.b;
        const ranges = this.rangeFlags;
        let lastRange = ranges.length > 1 ? 0 : -1;
        for (let i = 0; i < b.len; i++) {
            // Same range check as the driver; HarfRust reads the cluster at idx here, not at i.
            if (lastRange >= 0) {
                let range = lastRange;
                if (b.idx < b.len) {
                    range = this.rangeFor(range, b.cluster[b.idx]);
                    lastRange = range;
                }
                if ((ranges[range].flags & this.subtableFlags) === 0)
                    continue;
            }
            const glyph = b.glyph[i];
            if (glyph > 0xffff)
                continue;
            const replacement = this.lookup(sub.body, sub.end, glyph);
            if (replacement >= 0)
                this.replaceGlyphInplace(i, replacement);
        }
    }
    classOf(machine) {
        const b = this.b;
        return b.idx < b.len ? machine.classOf(b.glyph[b.idx]) : CLASS_END_OF_TEXT;
    }
    /** True when no end-of-text action can fire from `state` (condition 3 below). */
    eotSafe(sub, machine, state) {
        if (!machine.entry(state, CLASS_END_OF_TEXT))
            return state < 64;
        return !isActionable(sub, this.view, machine.flags, machine.payload);
    }
    drive(sub) {
        const machine = sub.machine;
        if (!machine)
            return;
        const b = this.b;
        const view = this.view;
        const type = sub.type;
        const inPlace = type === REARRANGEMENT || type === CONTEXTUAL;
        if (!inPlace)
            b.clearOutput();
        this.markSet = false;
        this.mark = 0;
        this.start = 0;
        this.end = 0;
        this.matchLength = 0;
        const ranges = this.rangeFlags;
        // With one range its flag was checked already.
        let lastRange = ranges.length > 1 ? 0 : -1;
        let state = START_OF_TEXT;
        const startEotSafe = this.eotSafe(sub, machine, START_OF_TEXT);
        b.idx = 0;
        drive: for (;;) {
            if (lastRange >= 0) {
                let range = lastRange;
                if (b.idx < b.len) {
                    range = this.rangeFor(range, b.cluster[b.idx]);
                    lastRange = range;
                }
                if ((ranges[range].flags & this.subtableFlags) === 0) {
                    if (b.idx === b.len || !b.successful)
                        break;
                    state = START_OF_TEXT;
                    b.nextGlyph();
                    continue;
                }
            }
            const klass = this.classOf(machine);
            if (!machine.entry(state, klass))
                break;
            const nextState = machine.newState;
            const flags = machine.flags;
            const payload = machine.payload;
            const actionable = isActionable(sub, view, flags, payload);
            const advance = (flags & DONT_ADVANCE) === 0;
            // Runs of non-actionable glyphs of one class from the start state back to it.
            if (lastRange < 0 &&
                state === START_OF_TEXT &&
                nextState === START_OF_TEXT &&
                startEotSafe &&
                !actionable &&
                advance) {
                for (;;) {
                    this.transition(type, flags, payload);
                    if (b.idx >= b.len || !b.successful)
                        break drive;
                    b.nextGlyph();
                    if (this.classOf(machine) !== klass)
                        break;
                }
                if (b.idx >= b.len || !b.successful)
                    break;
                continue;
            }
            // Safe to break before the current glyph when this transition has no action, breaking
            // here would reach the same state (from the start state, by an epsilon transition to it,
            // or by the same transition from it) and no end-of-text action follows the previous glyph.
            // https://github.com/harfbuzz/harfbuzz/issues/2860
            let safe = !actionable;
            if (safe) {
                let same = state === START_OF_TEXT || (!advance && nextState === START_OF_TEXT);
                if (!same && machine.entry(START_OF_TEXT, klass)) {
                    same =
                        !isActionable(sub, view, machine.flags, machine.payload) &&
                            machine.newState === nextState &&
                            ((machine.flags & DONT_ADVANCE) === 0) === advance;
                }
                safe = same && this.eotSafe(sub, machine, state);
            }
            if (!safe && b.backtrackLen() > 0 && b.idx < b.len)
                b.unsafeToBreakFromOutbuffer(b.backtrackLen() - 1, b.idx + 1);
            this.transition(type, flags, payload);
            state = nextState;
            if (b.idx >= b.len || !b.successful)
                break;
            if (advance) {
                b.nextGlyph();
            }
            else {
                if (b.maxOps <= 0)
                    b.nextGlyph();
                b.maxOps--;
            }
        }
        if (!inPlace)
            b.sync();
    }
    transition(type, flags, payload) {
        switch (type) {
            case REARRANGEMENT:
                this.rearrange(flags);
                break;
            case CONTEXTUAL:
                this.contextual(flags, payload);
                break;
            case LIGATURE:
                this.ligate(flags, payload);
                break;
            case INSERTION:
                this.insert(flags, payload);
                break;
        }
    }
    rearrange(flags) {
        const b = this.b;
        if (flags & SET_MARK)
            this.start = b.idx;
        if (flags & MARK_LAST)
            this.end = Math.min(b.idx + 1, b.len);
        if ((flags & VERB) === 0 || this.start >= this.end)
            return;
        const m = REARRANGEMENT_MAP[flags & VERB];
        const l = Math.min(2, m >> 4);
        const r = Math.min(2, m & 0x0f);
        const start = this.start;
        const end = this.end;
        const len = end - start;
        if (len < l + r || len > MAX_CONTEXT_LENGTH)
            return;
        b.mergeClusters(start, Math.min(b.idx + 1, b.len));
        b.mergeClusters(start, end);
        // Swap the first l glyphs with the last r: rotate the run left by l, then the rest right by r.
        for (let k = 0; k < l; k++)
            b.rotateLeft(start, end);
        for (let k = 0; k < r; k++)
            b.rotateRight(start, end - l);
        if (m >> 4 === 3)
            b.reverseRange(end - 2, end);
        if ((m & 0x0f) === 3)
            b.reverseRange(start, start + 2);
    }
    /** Substitution from lookup `index` of the subtable's list, or -1 (ContextualSubtable::lookup). */
    contextualLookup(index, glyph) {
        const sub = this.current;
        const list = sub.extra0;
        if (index >= Math.floor((sub.end - list) / 4) || glyph > 0xffff)
            return -1;
        const lookup = list + this.view.getUint32(list + index * 4);
        if (!isLookup(this.view, lookup, sub.end))
            return -1;
        return this.lookup(lookup, sub.end, glyph);
    }
    /** mort substitution at a signed word offset from the subtable start; -1 for none or glyph 0. */
    legacySubstitution(offset, glyph) {
        const sub = this.current;
        const word = offset + glyph;
        const p = sub.body + word * 2;
        if (word < 0 || glyph > 0xffff || p + 2 > sub.end)
            return -1;
        const replacement = this.view.getUint16(p);
        return replacement === 0 ? -1 : replacement;
    }
    substitution(index, glyph) {
        if (this.current.legacy)
            return index === 0 ? -1 : this.legacySubstitution(index, glyph);
        return index === 0xffff ? -1 : this.contextualLookup(index, glyph);
    }
    contextual(flags, payload) {
        const b = this.b;
        // CoreText applies neither substitution at end of text if no mark was set.
        if (b.idx === b.len && !this.markSet)
            return;
        // mort entries hold signed word offsets.
        const legacy = this.current.legacy;
        const markIndex = legacy ? this.view.getInt16(payload) : this.view.getUint16(payload);
        const currentIndex = legacy
            ? this.view.getInt16(payload + 2)
            : this.view.getUint16(payload + 2);
        let replacement = -1;
        if (this.mark < b.len)
            replacement = this.substitution(markIndex, b.glyph[this.mark]);
        if (replacement >= 0) {
            const end = Math.min(b.idx + 1, b.len);
            // unsafeToBreak walks from the mark to here; charge it like moveTo and mergeClusters do.
            const walk = end - this.mark;
            if (walk >= 0 && walk <= 255)
                b.maxOps -= walk;
            b.unsafeToBreak(this.mark, end);
            this.replaceGlyphInplace(this.mark, replacement);
        }
        replacement = -1;
        const idx = Math.min(b.idx, b.len - 1);
        replacement = this.substitution(currentIndex, b.glyph[idx]);
        if (replacement >= 0)
            this.replaceGlyphInplace(idx, replacement);
        if (flags & SET_MARK) {
            this.markSet = true;
            this.mark = b.idx;
        }
    }
    insertGlyphs(start, count) {
        const sub = this.current;
        const glyphs = sub.extra0;
        const available = Math.floor((sub.end - glyphs) / 2);
        for (let i = 0; i < count; i++) {
            if (start + i >= available)
                return false;
            this.outputGlyph(this.view.getUint16(glyphs + (start + i) * 2));
        }
        return true;
    }
    insert(flags, payload) {
        const b = this.b;
        const currentStart = this.view.getUint16(payload);
        const markedStart = this.view.getUint16(payload + 2);
        const markLoc = b.outLen;
        if (markedStart !== 0xffff) {
            const count = flags & MARKED_INSERT_COUNT;
            b.maxOps -= count;
            if (b.maxOps <= 0)
                return;
            const before = (flags & MARKED_INSERT_BEFORE) !== 0;
            const end = b.outLen;
            if (!b.moveTo(this.mark))
                return;
            if (b.idx < b.len && !before)
                b.copyGlyph();
            // KashidaLike is ignored, as in HarfBuzz.
            if (!this.insertGlyphs(markedStart, count))
                return;
            if (b.idx < b.len && !before)
                b.skipGlyph();
            if (!b.moveTo(end + count))
                return;
            b.unsafeToBreakFromOutbuffer(this.mark, Math.min(b.idx + 1, b.len));
        }
        if (flags & SET_MARK)
            this.mark = markLoc;
        if (currentStart !== 0xffff) {
            const count = (flags & CURRENT_INSERT_COUNT) >> 5;
            b.maxOps -= count;
            if (b.maxOps < 0)
                return;
            const before = (flags & CURRENT_INSERT_BEFORE) !== 0;
            const end = b.outLen;
            if (b.idx < b.len && !before)
                b.copyGlyph();
            if (!this.insertGlyphs(currentStart, count))
                return;
            if (b.idx < b.len && !before)
                b.skipGlyph();
            // With DontAdvance the inserted glyphs are processed next (harfbuzz#1224).
            b.moveTo(flags & DONT_ADVANCE ? end : end + count);
        }
    }
    ligate(flags, payload) {
        const b = this.b;
        const view = this.view;
        const positions = this.matchPositions;
        if (flags & SET_MARK) {
            // Do not mark the same index twice, in case DontAdvance was used.
            if (this.matchLength !== 0 &&
                positions[(this.matchLength - 1) % LIGATURE_MAX_MATCHES] === b.outLen)
                this.matchLength--;
            positions[this.matchLength % LIGATURE_MAX_MATCHES] = b.outLen;
            this.matchLength++;
        }
        const sub = this.current;
        const legacy = sub.legacy;
        // mort addresses actions and ligatures by byte offset and components by word offset, all
        // from the subtable start; morx indexes its three arrays.
        const legacyStart = flags & LEGACY_ACTION_OFFSET;
        if (legacy ? legacyStart === 0 : (flags & PERFORM_ACTION) === 0)
            return;
        const end = b.outLen;
        if (this.matchLength === 0 || b.idx >= b.len)
            return;
        const actions = legacy ? sub.body : sub.extra0;
        const components = legacy ? sub.body : sub.extra1;
        const ligatures = legacy ? sub.body : sub.extra2;
        const actionStep = legacy ? 1 : 4;
        let actionIndex = legacy ? legacyStart : view.getUint16(payload);
        let cursor = this.matchLength;
        let ligatureIndex = 0;
        for (;;) {
            if (cursor === 0) {
                // Stack underflow: clear the stack.
                this.matchLength = 0;
                break;
            }
            cursor--;
            if (!b.moveTo(positions[cursor % LIGATURE_MAX_MATCHES]))
                return;
            const actionAt = actions + actionIndex * actionStep;
            if (actionAt + 4 > sub.end)
                break;
            const action = view.getUint32(actionAt);
            let offset = action & LIG_ACTION_OFFSET;
            if (offset & 0x20000000)
                offset -= 0x40000000; // Sign-extend.
            const component = b.glyph[b.idx] + offset;
            const componentAt = components + component * 2;
            if (component < 0 || componentAt + 2 > sub.end)
                break;
            ligatureIndex += view.getUint16(componentAt);
            if (action & (LIG_ACTION_STORE | LIG_ACTION_LAST)) {
                const ligatureAt = ligatures + ligatureIndex * (legacy ? 1 : 2);
                if (ligatureAt + 2 > sub.end)
                    break;
                this.replaceGlyph(view.getUint16(ligatureAt));
                const ligEnd = positions[(this.matchLength - 1) % LIGATURE_MAX_MATCHES] + 1;
                // Delete the components after the ligature.
                while (this.matchLength - 1 > cursor) {
                    this.matchLength--;
                    if (!b.moveTo(positions[this.matchLength % LIGATURE_MAX_MATCHES]))
                        return;
                    this.deleteGlyph();
                }
                if (!b.moveTo(ligEnd))
                    return;
                b.mergeOutClusters(positions[cursor % LIGATURE_MAX_MATCHES], b.outLen);
            }
            actionIndex += legacy ? 4 : 1;
            if (action & LIG_ACTION_LAST)
                break;
        }
        b.moveTo(end);
    }
}
