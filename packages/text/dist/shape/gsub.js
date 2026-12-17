// GSUB lookup types 1 to 4 and 8. Ported from HarfRust harfrust/src/ot/lookup/gsub.rs (e55117d),
// after HarfBuzz OT/Layout/GSUB.
import { MATCH_ALWAYS, MATCH_COVERAGE, MATCH_GLYPH, MAX_NESTING_LEVEL, SKIP_NO, } from './apply.js';
import { GPROPS_BASE, GPROPS_LIGATURE, ligId, ligPropsForMark, withLigProps } from './buffer.js';
import { MAX_FEATURE_VALUE } from './map.js';
/** Applies one GSUB subtable at the current glyph, whose coverage index is `index`. */
export function applyGsub(ctx, type, subtable, index) {
    const view = ctx.view;
    const b = ctx.buffer;
    switch (type) {
        case 1: {
            if (view.getUint16(subtable) === 1) {
                const delta = view.getInt16(subtable + 4);
                ctx.replaceGlyph((b.glyph[b.idx] + delta) & 0xffff);
                return true;
            }
            if (index >= view.getUint16(subtable + 4))
                return false;
            ctx.replaceGlyph(view.getUint16(subtable + 6 + index * 2));
            return true;
        }
        case 2:
            return applyMultiple(ctx, subtable, index);
        case 3:
            return applyAlternate(ctx, subtable, index);
        case 4:
            return applyLigatureSet(ctx, subtable, index);
        case 8:
            return applyReverseChain(ctx, subtable, index);
        default:
            return false;
    }
}
/** Offset of entry `index` in a counted Offset16 array at `subtable + 4`, or 0. */
function countedOffset(view, subtable, index) {
    if (index >= view.getUint16(subtable + 4))
        return 0;
    const rel = view.getUint16(subtable + 6 + index * 2);
    return rel === 0 ? 0 : subtable + rel;
}
function applyMultiple(ctx, subtable, index) {
    const view = ctx.view;
    const b = ctx.buffer;
    const sequence = countedOffset(view, subtable, index);
    if (sequence === 0)
        return false;
    const count = view.getUint16(sequence);
    if (count === 0) {
        b.deleteGlyph();
        return true;
    }
    if (count === 1) {
        ctx.replaceGlyph(view.getUint16(sequence + 2));
        return true;
    }
    const v1 = b.var1[b.idx];
    const klass = v1 & GPROPS_LIGATURE ? GPROPS_BASE : 0;
    const id = ligId(v1);
    for (let i = 0; i < count; i++) {
        // Components of a glyph that is not part of a ligature are numbered for mark attachment.
        if (id === 0)
            b.var1[b.idx] = withLigProps(b.var1[b.idx], ligPropsForMark(0, i));
        ctx.outputGlyphForComponent(view.getUint16(sequence + 2 + i * 2), klass);
    }
    b.skipGlyph();
    return true;
}
function applyAlternate(ctx, subtable, index) {
    const view = ctx.view;
    const b = ctx.buffer;
    const set = countedOffset(view, subtable, index);
    if (set === 0)
        return false;
    const count = view.getUint16(set);
    if (count === 0)
        return false;
    const lookupMask = ctx.lookupMask;
    // The feature value selects the alternate; trailing zeros of the mask give its shift.
    const shift = 31 - Math.clz32(lookupMask & -lookupMask);
    let alt = (lookupMask & b.mask[b.idx]) >>> shift;
    if (alt === MAX_FEATURE_VALUE && ctx.random) {
        // The random choice depends on everything before it.
        b.unsafeToBreak(0, b.len);
        alt = (ctx.randomNumber() % count) + 1;
    }
    if (alt === 0 || alt > count)
        return false;
    ctx.replaceGlyph(view.getUint16(set + alt * 2));
    return true;
}
function applyLigatureSet(ctx, subtable, index) {
    const view = ctx.view;
    const b = ctx.buffer;
    const set = countedOffset(view, subtable, index);
    if (set === 0)
        return false;
    const count = view.getUint16(set);
    // The glyph after the current one rejects ligatures by their first component without a match.
    let second = -1;
    let unsafeTo = 0;
    if (count > 1) {
        const iter = ctx.contextIter;
        iter.reset(b.idx);
        iter.setMatch(MATCH_ALWAYS, 0, 0);
        if (iter.next()) {
            const i = iter.idx;
            unsafeTo = i + 1;
            // A skippable next glyph may not be the second component.
            if (iter.maySkip(b.glyph[i], b.var1[i], b.var2[i]) === SKIP_NO)
                second = b.glyph[i];
        }
    }
    let concat = false;
    for (let i = 0; i < count; i++) {
        if (!b.chargeOps(1))
            break;
        const rel = view.getUint16(set + 2 + i * 2);
        if (rel === 0)
            continue;
        const ligature = set + rel;
        const glyph = view.getUint16(ligature);
        const components = view.getUint16(ligature + 2);
        if (components <= 1) {
            ctx.replaceGlyph(glyph);
            return true;
        }
        if (second >= 0 && view.getUint16(ligature + 4) !== second) {
            concat = true;
            continue;
        }
        if (!ctx.matchInput(components - 1, MATCH_GLYPH, ligature + 4, 0)) {
            b.unsafeToConcat(b.idx, ctx.matchEnd);
            continue;
        }
        ctx.ligateInput(components, ctx.matchEnd, ctx.totalComponentCount, glyph);
        if (concat)
            b.unsafeToConcat(b.idx, unsafeTo);
        return true;
    }
    if (concat)
        b.unsafeToConcat(b.idx, unsafeTo);
    return false;
}
function applyReverseChain(ctx, subtable, index) {
    // Reverse lookups cannot be reached through a contextual lookup.
    if (ctx.nestingLeft !== MAX_NESTING_LEVEL)
        return false;
    const view = ctx.view;
    const b = ctx.buffer;
    const backtrackCount = view.getUint16(subtable + 4);
    const lookahead = subtable + 6 + backtrackCount * 2;
    const lookaheadCount = view.getUint16(lookahead);
    const substitutes = lookahead + 2 + lookaheadCount * 2;
    if (index >= view.getUint16(substitutes))
        return false;
    const substitute = view.getUint16(substitutes + 2 + index * 2);
    // A failed backtrack leaves the end at 0, as in HarfRust.
    ctx.matchStart = 0;
    ctx.lookaheadEnd = 0;
    if (!ctx.matchBacktrack(backtrackCount, MATCH_COVERAGE, subtable + 6, subtable) ||
        !ctx.matchLookahead(lookaheadCount, MATCH_COVERAGE, lookahead + 2, subtable, b.idx + 1)) {
        b.unsafeToConcatFromOutbuffer(ctx.matchStart, ctx.lookaheadEnd);
        return false;
    }
    b.unsafeToBreakFromOutbuffer(ctx.matchStart, ctx.lookaheadEnd);
    // The glyph is replaced in place and the position is left for the backward driver.
    ctx.replaceGlyphInplace(substitute);
    return true;
}
