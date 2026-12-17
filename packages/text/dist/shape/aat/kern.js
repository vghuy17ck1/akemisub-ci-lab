// Kerning from the kern table: pair formats 0, 2 and 3 and the format 1 state machine. Ported
// from HarfRust harfrust/src/aat/kern.rs (e55117d), after HarfBuzz hb-aat-layout-kerx-table.hh.
// HarfRust's per-subtable caches are not ported: the safe-to-break checks run on the fly, and a
// subtable no glyph of the buffer can start is walked anyway, which changes only the work budget
// and, with unsafe-to-concat on, the whole-buffer mark of a pair subtable.
import { kernPairValue } from '../../kern.js';
import { LOOKUP_IGNORE_MARKS, MATCH_ANY } from '../apply.js';
import { ATTACH_TYPE_CURSIVE, isBackward, isHorizontal, SCRATCH_HAS_GPOS_ATTACHMENT, } from '../buffer.js';
import { CLASS_END_OF_TEXT, LegacyStateTable, START_OF_TEXT } from './state-table.js';
const INT32_MIN = -0x80000000;
const INT32_MAX = 0x7fffffff;
export function satAdd(a, b) {
    return Math.max(INT32_MIN, Math.min(INT32_MAX, a + b));
}
/**
 * Applies a pair kerning value, split across the two glyphs unless it is cross-stream, in which
 * case only the second glyph moves.
 */
export function applyPairKerning(b, i, j, kern, horizontal, crossStream) {
    if (crossStream) {
        if (horizontal)
            b.yOffset[j] = kern;
        else
            b.xOffset[j] = kern;
        return;
    }
    const kern1 = kern >> 1;
    const kern2 = kern - kern1;
    if (horizontal) {
        b.xAdvance[i] = satAdd(b.xAdvance[i], kern1);
        b.xAdvance[j] = satAdd(b.xAdvance[j], kern2);
        b.xOffset[j] = satAdd(b.xOffset[j], kern2);
    }
    else {
        b.yAdvance[i] = satAdd(b.yAdvance[i], kern1);
        b.yAdvance[j] = satAdd(b.yAdvance[j], kern2);
        b.yOffset[j] = satAdd(b.yOffset[j], kern2);
    }
}
/**
 * Kerns each pair of neighbouring glyphs (marks skipped) that carries the kern mask. `kerning`
 * gives the value in font units. kern and kerx differ in where they resume after a glyph with no
 * partner.
 */
export function kernPairs(ctx, font, kernMask, crossStream, kerning, resumeAfterGap) {
    const b = ctx.buffer;
    // kern marks the whole buffer; kerx did so already and marks only the pairs that fail.
    if (!resumeAfterGap)
        b.unsafeToConcat();
    const horizontal = isHorizontal(b.direction);
    const useX = horizontal !== crossStream;
    ctx.setLookupMask(kernMask);
    ctx.lookupProps = LOOKUP_IGNORE_MARKS;
    ctx.updateMatchers();
    const iter = ctx.input;
    iter.setMatch(MATCH_ANY, 0, 0);
    iter.reset(0);
    let i = 0;
    while (i < b.len) {
        if ((b.mask[i] & kernMask) === 0) {
            i++;
            continue;
        }
        iter.resetFast(i);
        if (!iter.next()) {
            if (resumeAfterGap) {
                b.unsafeToConcat(i, iter.idx + 1);
                i++;
            }
            else {
                // Either the end of the buffer or a glyph outside the kern feature's range.
                i = iter.idx > i ? iter.idx + 1 : b.len;
            }
            continue;
        }
        const j = iter.idx;
        const raw = kerning(b.glyph[i], b.glyph[j]);
        const kern = useX ? font.emScaleX(raw) : font.emScaleY(raw);
        if (kern !== 0) {
            applyPairKerning(b, i, j, kern, horizontal, crossStream);
            if (crossStream)
                b.scratchFlags |= SCRATCH_HAS_GPOS_ATTACHMENT;
            b.unsafeToBreak(i, j + 1);
        }
        i = j;
    }
}
/** Marks every glyph as attached to the one before it (or after, backward), for cross-stream. */
export function attachAllInChain(b) {
    const chain = isBackward(b.direction) ? 1 : -1;
    for (let i = 0; i < b.len; i++) {
        b.attachType[i] = ATTACH_TYPE_CURSIVE;
        b.attachChain[i] = chain;
    }
}
/** Apple variation subtables have no meaning at the default instance. */
function isVariable(view, kernOffset, sub) {
    return view.getUint16(kernOffset) !== 0 && (sub.coverage & 0x2000) !== 0;
}
/**
 * Applies the kern table. `ctx` is a GPOS apply context borrowed for its glyph iterator.
 *
 * @param kernMask mask of the kern feature
 * @param requestedKerning false when the user turned kerning off; the state machine still runs
 */
export function applyKern(ctx, font, kernOffset, kernMask, requestedKerning) {
    const b = ctx.buffer;
    const view = font.view;
    const horizontal = isHorizontal(b.direction);
    const backward = isBackward(b.direction);
    let seenCrossStream = false;
    let reversed = false;
    for (const sub of font.kern) {
        if (isVariable(view, kernOffset, sub))
            continue;
        if (horizontal !== sub.horizontal)
            continue;
        if (!b.chargeOps(b.len))
            break;
        if (!seenCrossStream && sub.crossStream) {
            // Cross-stream shifts carry over to the glyphs that follow.
            seenCrossStream = true;
            attachAllInChain(b);
        }
        const end = sub.offset + sub.length;
        const machine = sub.format === 1 ? LegacyStateTable.read(view, sub.body, end) : undefined;
        const isPair = sub.format === 0 || sub.format === 2 || sub.format === 3;
        if (sub.format === 1 ? machine === undefined : !isPair)
            continue;
        // Pairs are looked up in visual order.
        if (backward !== reversed) {
            b.reverse();
            reversed = !reversed;
        }
        if (machine) {
            stateMachineKern(b, font, machine, sub, kernMask);
        }
        else if (requestedKerning) {
            const kerning = (l, r) => kernPairValue(view, sub, l, r);
            kernPairs(ctx, font, kernMask, sub.crossStream, kerning, false);
        }
    }
    if (reversed)
        b.reverse();
}
// Whether starting from the start state on this class would take the same quiet transition.
function wouldbeMatches(table, klass, next, advance) {
    if (!table.entry(START_OF_TEXT, klass))
        return false;
    return ((table.flags & 0x3fff) === 0 &&
        table.newState === next &&
        ((table.flags & 0x4000) === 0) === advance);
}
function stateMachineKern(b, font, table, sub, kernMask) {
    const stack = new Int32Array(8);
    let depth = 0;
    let state = START_OF_TEXT;
    b.idx = 0;
    // True when no end-of-text action can fire after this state.
    const endSafe = (s) => !table.entry(s, CLASS_END_OF_TEXT) || (table.flags & 0x3fff) === 0;
    for (;;) {
        const klass = b.idx < b.len ? table.classOf(b.glyph[b.idx]) : CLASS_END_OF_TEXT;
        if (!table.entry(state, klass))
            break;
        const next = table.newState;
        const flags = table.flags;
        const actionable = (flags & 0x3fff) !== 0;
        const advance = (flags & 0x4000) === 0;
        // The wouldbe lookup overwrites the entry, so it comes after its fields were read.
        const safeToBreak = !actionable &&
            (state === START_OF_TEXT ||
                (!advance && next === START_OF_TEXT) ||
                wouldbeMatches(table, klass, next, advance)) &&
            endSafe(state);
        if (!safeToBreak && b.backtrackLen() > 0 && b.idx < b.len)
            b.unsafeToBreakFromOutbuffer(b.backtrackLen() - 1, b.idx + 1);
        // Transition.
        if ((flags & 0x8000) !== 0) {
            if (depth < stack.length)
                stack[depth++] = b.idx;
            else
                depth = 0; // Probably not what CoreText does, but better.
        }
        if (actionable && depth !== 0)
            depth = applyActions(b, font, sub, kernMask, flags, stack, depth);
        state = next;
        if (b.idx >= b.len)
            break;
        b.maxOps--;
        if (advance || b.maxOps <= 0)
            b.nextGlyph();
    }
}
/** Pops the kerning stack, applying the value list at the entry's offset. Returns the new depth. */
function applyActions(b, font, sub, kernMask, flags, stack, depthIn) {
    let depth = depthIn;
    const view = font.view;
    const cross = sub.crossStream;
    const useX = isHorizontal(b.direction) !== cross;
    let offset = sub.body + (flags & 0x3fff);
    const readValue = (at) => at + 2 <= view.byteLength ? view.getInt16(at) : undefined;
    let value = readValue(offset);
    if (value === undefined)
        return 0;
    // An odd value ends the list.
    let last = false;
    while (!last && depth !== 0) {
        const idx = stack[--depth];
        let v = value ?? 0;
        offset += 2;
        value = readValue(offset) ?? 0;
        if (idx >= b.len)
            continue;
        last = (v & 1) !== 0;
        v &= ~1;
        kernGlyph(b, idx, v, useX ? font.emScaleX(v) : font.emScaleY(v), cross, kernMask);
    }
    return depth;
}
/**
 * Applies one kerning value to a glyph of the stack: a cross-stream value moves an attached glyph,
 * another kerns the advance. CoreText applies kern, cross-stream or not, only when no earlier
 * subtable did.
 */
export function kernGlyph(b, idx, v, scaled, cross, kernMask) {
    const horizontal = isHorizontal(b.direction);
    let hasAttachment = false;
    const glyphMask = b.mask[idx];
    if (horizontal) {
        if (cross) {
            // Undocumented in the spec, but described in the kern table example.
            if (v === -0x8000) {
                b.attachType[idx] = 0;
                b.attachChain[idx] = 0;
                b.yOffset[idx] = 0;
            }
            else if (b.attachType[idx] !== 0) {
                b.yOffset[idx] = satAdd(b.yOffset[idx], scaled);
                hasAttachment = true;
            }
        }
        else if ((glyphMask & kernMask) !== 0) {
            b.xAdvance[idx] = satAdd(b.xAdvance[idx], scaled);
            b.xOffset[idx] = satAdd(b.xOffset[idx], scaled);
        }
    }
    else if (cross) {
        // CoreText has no cross-stream kerning in vertical text; HarfBuzz does.
        if (v === -0x8000) {
            b.attachType[idx] = 0;
            b.attachChain[idx] = 0;
            b.xOffset[idx] = 0;
        }
        else if (b.attachType[idx] !== 0) {
            b.xOffset[idx] = satAdd(b.xOffset[idx], scaled);
            hasAttachment = true;
        }
    }
    else if ((glyphMask & kernMask) !== 0 && b.yOffset[idx] === 0) {
        b.yAdvance[idx] = satAdd(b.yAdvance[idx], scaled);
        b.yOffset[idx] = satAdd(b.yOffset[idx], scaled);
    }
    if (hasAttachment)
        b.scratchFlags |= SCRATCH_HAS_GPOS_ATTACHMENT;
}
