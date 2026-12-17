// Contextual and chained contextual lookups, shared by GSUB (types 5, 6) and GPOS (types 7, 8).
// Ported from HarfRust harfrust/src/ot/lookup/context.rs (e55117d), after HarfBuzz
// hb-ot-layout-gsubgpos.hh. The rule set digests are left out: they only save work.
import { classValue } from '../layout.js';
import { MATCH_ALWAYS, MATCH_CLASS, MATCH_COVERAGE, MATCH_GLYPH, SKIP_NO, } from './apply.js';
/** Applies a context subtable at the current glyph, whose coverage index is `index`. */
export function applyContext(ctx, chained, subtable, index) {
    const view = ctx.view;
    const b = ctx.buffer;
    const format = view.getUint16(subtable);
    if (format === 1) {
        return applyRuleSet(ctx, chained, subtable + 4, subtable, index, MATCH_GLYPH, 0, 0, 0);
    }
    if (format === 2) {
        const at = (rel) => (rel === 0 ? 0 : subtable + rel);
        if (chained) {
            const backtrack = at(view.getUint16(subtable + 4));
            const input = at(view.getUint16(subtable + 6));
            const lookahead = at(view.getUint16(subtable + 8));
            const klass = classValue(view, input, b.glyph[b.idx]);
            const sets = subtable + 10;
            return applyRuleSet(ctx, true, sets, subtable, klass, MATCH_CLASS, backtrack, input, lookahead);
        }
        const input = at(view.getUint16(subtable + 4));
        const klass = classValue(view, input, b.glyph[b.idx]);
        return applyRuleSet(ctx, false, subtable + 6, subtable, klass, MATCH_CLASS, 0, input, 0);
    }
    if (format !== 3)
        return false;
    if (!chained) {
        const glyphCount = view.getUint16(subtable + 2);
        const recordCount = view.getUint16(subtable + 4);
        if (glyphCount === 0)
            return false;
        if (!ctx.matchInput(glyphCount - 1, MATCH_COVERAGE, subtable + 8, subtable)) {
            b.unsafeToConcat(b.idx, ctx.matchEnd);
            return false;
        }
        const matchEnd = ctx.matchEnd;
        b.unsafeToBreak(b.idx, matchEnd);
        ctx.applyNested(glyphCount - 1, matchEnd, subtable + 6 + glyphCount * 2, recordCount);
        return true;
    }
    const backtrackCount = view.getUint16(subtable + 2);
    const input = subtable + 4 + backtrackCount * 2;
    const inputCount = view.getUint16(input);
    if (inputCount === 0)
        return false;
    const lookahead = input + 2 + inputCount * 2;
    const lookaheadCount = view.getUint16(lookahead);
    const records = lookahead + 2 + lookaheadCount * 2;
    if (!ctx.matchInput(inputCount - 1, MATCH_COVERAGE, input + 4, subtable))
        return false;
    const matchEnd = ctx.matchEnd;
    if (!ctx.matchLookahead(lookaheadCount, MATCH_COVERAGE, lookahead + 2, subtable, matchEnd)) {
        b.unsafeToConcat(b.idx, ctx.lookaheadEnd);
        return false;
    }
    const end = ctx.lookaheadEnd;
    if (!ctx.matchBacktrack(backtrackCount, MATCH_COVERAGE, subtable + 4, subtable)) {
        b.unsafeToConcatFromOutbuffer(ctx.matchStart, end);
        return false;
    }
    b.unsafeToBreakFromOutbuffer(ctx.matchStart, end);
    ctx.applyNested(inputCount - 1, matchEnd, records + 2, view.getUint16(records));
    return true;
}
// The glyphs after the current one that the rules are pre-matched against.
let firstAfter = 0;
let unsafeToFirst = 0;
let secondAfter = -1;
let unsafeToSecond = 0;
const PREMATCH_GLYPHS = 0;
const PREMATCH_TRY_ALL = 1;
const PREMATCH_END = 2;
// Finds the first two glyphs after the current one, which skipping does not pass over. A
// glyph that may be skipped sends every rule down the full match. For PREMATCH_END,
// `unsafeToFirst` is where the failed look ended.
function prematch(ctx) {
    const b = ctx.buffer;
    const iter = ctx.contextIter;
    iter.reset(b.idx);
    iter.setMatch(MATCH_ALWAYS, 0, 0);
    if (!iter.next()) {
        unsafeToFirst = iter.idx + 1;
        return PREMATCH_END;
    }
    firstAfter = iter.idx;
    if (maySkipAt(ctx, firstAfter) !== SKIP_NO)
        return PREMATCH_TRY_ALL;
    unsafeToFirst = firstAfter + 1;
    secondAfter = -1;
    if (iter.next()) {
        if (maySkipAt(ctx, iter.idx) !== SKIP_NO)
            return PREMATCH_TRY_ALL;
        secondAfter = iter.idx;
        unsafeToSecond = iter.idx + 1;
    }
    return PREMATCH_GLYPHS;
}
function maySkipAt(ctx, i) {
    const b = ctx.buffer;
    return ctx.contextIter.maySkip(b.glyph[i], b.var1[i], b.var2[i]);
}
// Whether the glyph at `i` matches a rule value; a glyph outside the buffer matches nothing.
function valueMatches(ctx, kind, data, i, value) {
    const b = ctx.buffer;
    if (i >= b.len)
        return false;
    const glyph = b.glyph[i];
    return kind === MATCH_CLASS ? classValue(ctx.view, data, glyph) === value : glyph === value;
}
/**
 * Tries the rules of set `index` in order. `sets` points at the set count, followed by Offset16s
 * relative to `base`. The three data values are the class definitions for class matching.
 *
 * Rules are first matched on the two glyphs after the current one. That rejects most of them
 * without a full match, and the range a rejection depended on is marked unsafe to concat.
 */
function applyRuleSet(ctx, chained, sets, base, index, kind, backtrackData, inputData, lookaheadData) {
    const view = ctx.view;
    const b = ctx.buffer;
    if (index >= view.getUint16(sets))
        return false;
    const setRel = view.getUint16(sets + 2 + index * 2);
    if (setRel === 0)
        return false;
    const set = base + setRel;
    const count = view.getUint16(set);
    const rule = (i) => set + view.getUint16(set + 2 + i * 2);
    const fullMatch = (at) => applyRule(ctx, chained, at, kind, backtrackData, inputData, lookaheadData);
    const mode = prematch(ctx);
    if (mode === PREMATCH_TRY_ALL) {
        for (let i = 0; i < count; i++) {
            if (!b.chargeOps(1))
                break;
            if (fullMatch(rule(i)))
                return true;
        }
        return false;
    }
    if (mode === PREMATCH_END) {
        // Only rules without more input or lookahead can match.
        const unsafeTo = unsafeToFirst;
        let concat = false;
        for (let i = 0; i < count; i++) {
            if (!b.chargeOps(1))
                break;
            const at = rule(i);
            const probe = probeRule(view, chained, at);
            if (probe.inputLen > 1 || probe.lookaheadLen > 0)
                concat = true;
            else if (fullMatch(at)) {
                if (concat)
                    b.unsafeToConcat(b.idx, unsafeTo);
                return true;
            }
        }
        if (concat)
            b.unsafeToConcat(b.idx, unsafeTo);
        return false;
    }
    const first = firstAfter;
    const second = secondAfter;
    const unsafeTo1 = unsafeToFirst;
    const unsafeTo2 = unsafeToSecond;
    let unsafeTo = -1;
    let i = 0;
    while (i < count) {
        if (!b.chargeOps(1))
            break;
        const at = rule(i);
        const probe = probeRule(view, chained, at);
        const inputLen = probe.inputLen;
        const firstMatches = inputLen > 1
            ? valueMatches(ctx, kind, inputData, first, view.getUint16(probe.input))
            : probe.lookaheadLen === 0 ||
                valueMatches(ctx, kind, lookaheadData, first, view.getUint16(probe.lookahead));
        if (firstMatches) {
            let secondMatches = true;
            if (second >= 0) {
                if (inputLen > 2)
                    secondMatches = valueMatches(ctx, kind, inputData, second, view.getUint16(probe.input + 2));
                else if (probe.lookaheadLen > 2 - inputLen)
                    secondMatches = valueMatches(ctx, kind, lookaheadData, second, view.getUint16(probe.lookahead + (2 - inputLen) * 2));
            }
            if (!secondMatches)
                unsafeTo = unsafeTo2;
            else if (fullMatch(at)) {
                if (unsafeTo >= 0)
                    b.unsafeToConcat(b.idx, unsafeTo);
                return true;
            }
            i++;
            continue;
        }
        if (unsafeTo < 0)
            unsafeTo = unsafeTo1;
        if (inputLen <= 1) {
            i++;
            continue;
        }
        // Rules are sorted by their first input, so the ones sharing it fail the same way.
        const firstInput = view.getUint16(probe.input);
        let next = i + 1;
        while (next < count) {
            const other = probeRule(view, chained, rule(next));
            if (other.inputLen <= 1 || view.getUint16(other.input) !== firstInput)
                break;
            next++;
        }
        b.chargeOps(next - i - 1);
        i = next;
    }
    if (unsafeTo >= 0)
        b.unsafeToConcat(b.idx, unsafeTo);
    return false;
}
// Where the values of a rule sit: the input count including the first glyph, the offset of its
// first value after that, and the lookahead likewise.
const ruleProbe = { inputLen: 0, input: 0, lookaheadLen: 0, lookahead: 0 };
function probeRule(view, chained, rule) {
    if (!chained) {
        ruleProbe.inputLen = Math.max(view.getUint16(rule), 1);
        ruleProbe.input = rule + 4;
        ruleProbe.lookaheadLen = 0;
        ruleProbe.lookahead = 0;
        return ruleProbe;
    }
    const backtrackCount = view.getUint16(rule);
    const input = rule + 2 + backtrackCount * 2;
    const inputCount = view.getUint16(input);
    ruleProbe.inputLen = Math.max(inputCount, 1);
    ruleProbe.input = input + 2;
    const lookahead = input + 2 + Math.max(inputCount - 1, 0) * 2;
    ruleProbe.lookaheadLen = view.getUint16(lookahead);
    ruleProbe.lookahead = lookahead + 2;
    return ruleProbe;
}
// Matches one rule in full and applies its lookups.
function applyRule(ctx, chained, rule, kind, backtrackData, inputData, lookaheadData) {
    const view = ctx.view;
    const b = ctx.buffer;
    if (!chained) {
        const glyphCount = view.getUint16(rule);
        const recordCount = view.getUint16(rule + 2);
        const inputLen = glyphCount === 0 ? 0 : glyphCount - 1;
        if (!ctx.matchInput(inputLen, kind, rule + 4, inputData))
            return false;
        const matchEnd = ctx.matchEnd;
        b.unsafeToBreak(b.idx, matchEnd);
        ctx.applyNested(inputLen, matchEnd, rule + 4 + inputLen * 2, recordCount);
        return true;
    }
    const backtrackCount = view.getUint16(rule);
    const input = rule + 2 + backtrackCount * 2;
    const inputCount = view.getUint16(input);
    const inputLen = inputCount === 0 ? 0 : inputCount - 1;
    const lookahead = input + 2 + inputLen * 2;
    const lookaheadCount = view.getUint16(lookahead);
    const records = lookahead + 2 + lookaheadCount * 2;
    if (!ctx.matchInput(inputLen, kind, input + 2, inputData)) {
        // The input failed at the current glyph, so nothing past it was read.
        return false;
    }
    const matchEnd = ctx.matchEnd;
    if (!ctx.matchLookahead(lookaheadCount, kind, lookahead + 2, lookaheadData, matchEnd)) {
        b.unsafeToConcat(b.idx, ctx.lookaheadEnd);
        return false;
    }
    const end = ctx.lookaheadEnd;
    if (!ctx.matchBacktrack(backtrackCount, kind, rule + 2, backtrackData)) {
        b.unsafeToConcatFromOutbuffer(ctx.matchStart, end);
        return false;
    }
    b.unsafeToBreakFromOutbuffer(ctx.matchStart, end);
    ctx.applyNested(inputLen, matchEnd, records + 2, view.getUint16(records));
    return true;
}
