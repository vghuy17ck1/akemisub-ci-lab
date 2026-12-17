// Whether a GSUB subtable would substitute a glyph sequence, as HarfBuzz's would_apply in
// hb-ot-layout-gsubgpos.hh and HarfRust harfrust/src/ot/lookup (e55117d). Context subtables only
// match their input; `zeroContext` also rejects rules with backtrack or lookahead.
import { classValue, coverageIndex } from '../layout.js';
/** `glyphs[0..count)` is the sequence; `coverage` is the subtable's first coverage table. */
export function wouldApplySubtable(view, type, subtable, coverage, glyphs, count, zeroContext) {
    const first = glyphs[0];
    switch (type) {
        // These substitute a single glyph.
        case 1:
        case 2:
        case 3:
        case 8:
            return count === 1 && coverageIndex(view, coverage, first) >= 0;
        case 4:
            return ligatureWouldApply(view, subtable, coverage, glyphs, count);
        case 5:
            return contextWouldApply(view, false, subtable, coverage, glyphs, count, zeroContext);
        case 6:
            return contextWouldApply(view, true, subtable, coverage, glyphs, count, zeroContext);
        default:
            return false;
    }
}
function ligatureWouldApply(view, subtable, coverage, glyphs, count) {
    const index = coverageIndex(view, coverage, glyphs[0]);
    if (index < 0 || index >= view.getUint16(subtable + 4))
        return false;
    const set = subtable + view.getUint16(subtable + 6 + index * 2);
    const ligatures = view.getUint16(set);
    for (let k = 0; k < ligatures; k++) {
        const ligature = set + view.getUint16(set + 2 + k * 2);
        if (view.getUint16(ligature + 2) !== count)
            continue;
        let matched = true;
        for (let c = 1; c < count && matched; c++)
            matched = view.getUint16(ligature + 4 + (c - 1) * 2) === glyphs[c];
        if (matched)
            return true;
    }
    return false;
}
function contextWouldApply(view, chained, subtable, coverage, glyphs, count, zeroContext) {
    const format = view.getUint16(subtable);
    if (format === 1) {
        const index = coverageIndex(view, coverage, glyphs[0]);
        if (index < 0)
            return false;
        return ruleSetWouldApply(view, chained, subtable, 4, index, -1, glyphs, count, zeroContext);
    }
    if (format === 2) {
        const classDefAt = chained ? 6 : 4;
        const rel = view.getUint16(subtable + classDefAt);
        const classDef = rel === 0 ? 0 : subtable + rel;
        const klass = classValue(view, classDef, glyphs[0]);
        const sets = chained ? 10 : 6;
        return ruleSetWouldApply(view, chained, subtable, sets, klass, classDef, glyphs, count, zeroContext);
    }
    if (format !== 3)
        return false;
    // Format 3 checks the inputs after the first, like HarfBuzz.
    let inputs;
    let inputCount;
    if (chained) {
        const backtrack = view.getUint16(subtable + 2);
        const inputAt = subtable + 4 + backtrack * 2;
        inputCount = view.getUint16(inputAt);
        const lookahead = view.getUint16(inputAt + 2 + inputCount * 2);
        if (zeroContext && (backtrack !== 0 || lookahead !== 0))
            return false;
        inputs = inputAt + 2;
    }
    else {
        inputCount = view.getUint16(subtable + 2);
        inputs = subtable + 6;
    }
    if (count !== inputCount)
        return false;
    for (let i = 1; i < count; i++) {
        const cov = subtable + view.getUint16(inputs + i * 2);
        if (coverageIndex(view, cov, glyphs[i]) < 0)
            return false;
    }
    return true;
}
/**
 * Rules of rule set `index`, whose offsets follow a count at `subtable + countAt`. Format 2
 * passes its input class definition (0 when absent); format 1 passes -1 to match glyph ids.
 */
function ruleSetWouldApply(view, chained, subtable, countAt, index, classDef, glyphs, count, zeroContext) {
    if (index >= view.getUint16(subtable + countAt))
        return false;
    const rel = view.getUint16(subtable + countAt + 2 + index * 2);
    if (rel === 0)
        return false;
    const set = subtable + rel;
    const rules = view.getUint16(set);
    for (let r = 0; r < rules; r++) {
        const rule = set + view.getUint16(set + 2 + r * 2);
        let input;
        let inputCount;
        if (chained) {
            const backtrack = view.getUint16(rule);
            const inputAt = rule + 2 + backtrack * 2;
            inputCount = view.getUint16(inputAt);
            const lookahead = view.getUint16(inputAt + 2 + Math.max(0, inputCount - 1) * 2);
            if (zeroContext && (backtrack !== 0 || lookahead !== 0))
                continue;
            input = inputAt + 2;
        }
        else {
            inputCount = view.getUint16(rule);
            input = rule + 4;
        }
        if (inputCount !== count)
            continue;
        let matched = true;
        for (let i = 1; i < count && matched; i++) {
            const value = view.getUint16(input + (i - 1) * 2);
            const glyph = glyphs[i];
            matched = classDef < 0 ? value === glyph : classValue(view, classDef, glyph) === value;
        }
        if (matched)
            return true;
    }
    return false;
}
