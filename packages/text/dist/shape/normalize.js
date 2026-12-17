// Unicode normalization against the font's coverage. Ported from HarfRust
// harfrust/src/normalize.rs (e55117d), after HarfBuzz hb-ot-shape-normalize.cc.
import { compose, decompose, GC_SPACE_SEPARATOR, isVariationSelector, SPACE_NOT, spaceFallback, } from '../unicode/unicode.js';
import { isUnicodeMark, modifiedCcc, SCRATCH_HAS_CGJ, SCRATCH_HAS_SPACE_FALLBACK, SCRATCH_HAS_VARIATION_SELECTOR_FALLBACK, UPROPS_GC, UPROPS_HIDDEN, UPROPS_IGNORABLE, } from './buffer.js';
import { NORMALIZATION_AUTO, NORMALIZATION_COMPOSED_DIACRITICS, NORMALIZATION_COMPOSED_DIACRITICS_NO_SHORT_CIRCUIT, NORMALIZATION_DECOMPOSED, NORMALIZATION_NONE, } from './complex/shaper.js';
// Longer mark sequences are left unsorted (HB_OT_SHAPE_MAX_COMBINING_MARKS).
const MAX_COMBINING_MARKS = 32;
const pair = new Uint32Array(2);
// During normalization var1 holds the glyph the font maps the character to.
function outputChar(b, unichar, glyph) {
    if (b.idx < b.len)
        b.var1[b.idx] = glyph;
    b.outputGlyph(unichar);
    if (b.outLen > 0)
        b.initOutUnicodeProps(b.outLen - 1);
}
function nextChar(b, glyph) {
    b.var1[b.idx] = glyph;
    b.nextGlyph();
}
/** Emits the decomposition of `ab` when the font covers it. Returns the number of characters. */
function decomposeChar(plan, font, b, shortest, ab) {
    const hook = plan.complex.decompose;
    if (!(hook ? hook(plan, font, ab, pair) : decompose(ab, pair)))
        return 0;
    const funcs = font.funcs;
    const a = pair[0];
    const second = pair[1];
    const aGlyph = funcs.nominalGlyph(a);
    let bGlyph = 0;
    if (second !== 0) {
        bGlyph = funcs.nominalGlyph(second);
        if (bGlyph === 0)
            return 0;
    }
    if (aGlyph !== 0 && shortest) {
        outputChar(b, a, aGlyph);
        if (second === 0)
            return 1;
        outputChar(b, second, bGlyph);
        return 2;
    }
    const ret = decomposeChar(plan, font, b, shortest, a);
    if (ret !== 0) {
        if (second === 0)
            return ret;
        outputChar(b, second, bGlyph);
        return ret + 1;
    }
    if (aGlyph !== 0) {
        outputChar(b, a, aGlyph);
        if (second === 0)
            return 1;
        outputChar(b, second, bGlyph);
        return 2;
    }
    return 0;
}
function decomposeCurrent(plan, font, b, shortest) {
    const funcs = font.funcs;
    const u = b.glyph[b.idx];
    const glyph = funcs.nominalGlyph(u);
    if (glyph !== 0 && shortest) {
        nextChar(b, glyph);
        return;
    }
    if (decomposeChar(plan, font, b, shortest, u) > 0) {
        b.skipGlyph();
        return;
    }
    if (glyph !== 0) {
        nextChar(b, glyph);
        return;
    }
    const v2 = b.var2[b.idx];
    if ((v2 & UPROPS_GC) === GC_SPACE_SEPARATOR) {
        const type = spaceFallback(u);
        if (type !== SPACE_NOT) {
            let space = funcs.nominalGlyph(0x20);
            if (space === 0 && b.invisible >= 0)
                space = b.invisible;
            if (space !== 0) {
                // The space kind goes to the high props byte for the positioning fallback.
                b.var2[b.idx] = (v2 & 0xffff00ff) | (type << 8);
                nextChar(b, space);
                b.scratchFlags |= SCRATCH_HAS_SPACE_FALLBACK;
                return;
            }
        }
    }
    if (u === 0x2011) {
        // Non-breaking hyphen falls back to the plain hyphen.
        const other = funcs.nominalGlyph(0x2010);
        if (other !== 0) {
            nextChar(b, other);
            return;
        }
    }
    nextChar(b, 0);
}
function setCurrentGlyph(b, funcs) {
    const glyph = funcs.nominalGlyph(b.glyph[b.idx]);
    if (glyph !== 0)
        b.var1[b.idx] = glyph;
}
function handleVariationSelectorCluster(b, funcs, end) {
    while (b.idx < end - 1 && b.successful) {
        if (isVariationSelector(b.glyph[b.idx + 1])) {
            const base = b.glyph[b.idx];
            const glyph = funcs.variationGlyph(base, b.glyph[b.idx + 1]);
            if (glyph !== 0) {
                b.var1[b.idx] = glyph;
                b.replaceTwoWithOne(base);
            }
            else {
                // The font lacks the sequence: keep the base and mark the selector.
                setCurrentGlyph(b, funcs);
                b.nextGlyph();
                b.scratchFlags |= SCRATCH_HAS_VARIATION_SELECTOR_FALLBACK;
                b.setVariationSelector(b.idx, true);
                if (b.notFoundVariationSelector >= 0)
                    b.var2[b.idx] = b.var2[b.idx] & ~UPROPS_IGNORABLE;
                setCurrentGlyph(b, funcs);
                b.nextGlyph();
            }
            // Skip any further variation selectors.
            while (b.idx < end && isVariationSelector(b.glyph[b.idx])) {
                setCurrentGlyph(b, funcs);
                b.nextGlyph();
            }
        }
        else {
            setCurrentGlyph(b, funcs);
            b.nextGlyph();
        }
    }
    if (b.idx < end) {
        setCurrentGlyph(b, funcs);
        b.nextGlyph();
    }
}
function decomposeMultiCharCluster(plan, font, b, end, shortCircuit) {
    for (let i = b.idx; i < end && b.successful; i++) {
        if (isVariationSelector(b.glyph[i])) {
            handleVariationSelectorCluster(b, font.funcs, end);
            return;
        }
    }
    while (b.idx < end && b.successful)
        decomposeCurrent(plan, font, b, shortCircuit);
}
/** Decomposes, reorders marks and recomposes, guided by what the font can show. */
export function normalize(plan, font, b) {
    if (b.len === 0)
        return;
    const funcs = font.funcs;
    const complex = plan.complex;
    let mode = complex.normalizationPreference;
    if (mode === NORMALIZATION_AUTO)
        mode = NORMALIZATION_COMPOSED_DIACRITICS;
    const alwaysShortCircuit = mode === NORMALIZATION_NONE;
    const mightShortCircuit = alwaysShortCircuit ||
        (mode !== NORMALIZATION_DECOMPOSED &&
            mode !== NORMALIZATION_COMPOSED_DIACRITICS_NO_SHORT_CIRCUIT);
    let allSimple = true;
    // First round: decompose.
    b.clearOutput();
    const count = b.len;
    b.idx = 0;
    for (;;) {
        let end = b.idx + 1;
        while (end < count && !isUnicodeMark(b.var2[end]))
            end++;
        // Leave the last base for the mark cluster that follows.
        if (end < count)
            end--;
        // Simple run: characters the font has need nothing more.
        while (mightShortCircuit && b.idx < end && b.successful) {
            const glyph = funcs.nominalGlyph(b.glyph[b.idx]);
            if (glyph === 0)
                break;
            nextChar(b, glyph);
        }
        while (b.idx < end && b.successful)
            decomposeCurrent(plan, font, b, mightShortCircuit);
        if (b.idx === count || !b.successful)
            break;
        allSimple = false;
        // Base plus marks.
        end = b.idx + 1;
        while (end < count && isUnicodeMark(b.var2[end]))
            end++;
        decomposeMultiCharCluster(plan, font, b, end, alwaysShortCircuit);
        if (b.idx >= count || !b.successful)
            break;
    }
    b.sync();
    // Second round: reorder marks into canonical order.
    if (!allSimple) {
        const n = b.len;
        let i = 0;
        while (i < n) {
            if (modifiedCcc(b.var2[i]) === 0) {
                i++;
                continue;
            }
            let end = i + 1;
            while (end < n && modifiedCcc(b.var2[end]) !== 0)
                end++;
            if (end - i <= MAX_COMBINING_MARKS) {
                b.sortByCombiningClass(i, end);
                complex.reorderMarks?.(plan, b, i, end);
            }
            i = end + 1;
        }
    }
    if (b.scratchFlags & SCRATCH_HAS_CGJ) {
        // A CGJ that does not block reordering can be skipped by lookups like other ignorables.
        for (let i = 1; i + 1 < b.len; i++) {
            if (b.glyph[i] !== 0x034f)
                continue;
            const last = modifiedCcc(b.var2[i - 1]);
            const next = modifiedCcc(b.var2[i + 1]);
            if (next === 0 || last <= next)
                b.var2[i] = b.var2[i] & ~UPROPS_HIDDEN;
        }
    }
    // Third round: recompose.
    if (allSimple || !b.successful)
        return;
    if (mode !== NORMALIZATION_COMPOSED_DIACRITICS &&
        mode !== NORMALIZATION_COMPOSED_DIACRITICS_NO_SHORT_CIRCUIT)
        return;
    const composeHook = complex.compose;
    const n = b.len;
    let starter = 0;
    b.clearOutput();
    b.nextGlyph();
    while (b.idx < n && b.successful) {
        const cur = b.var2[b.idx];
        // Compose a mark with the starter when nothing between them blocks it.
        if (isUnicodeMark(cur) &&
            (starter === b.outLen - 1 || modifiedCcc(b.ovar2[b.outLen - 1]) < modifiedCcc(cur))) {
            const a = b.oglyph[starter];
            const c = b.glyph[b.idx];
            const composed = composeHook ? composeHook(plan, font, a, c) : compose(a, c);
            const glyph = composed === 0 ? 0 : funcs.nominalGlyph(composed);
            if (glyph !== 0) {
                b.nextGlyph();
                if (!b.successful)
                    return;
                b.mergeOutClusters(starter, b.outLen);
                b.outLen--;
                b.oglyph[starter] = composed;
                b.ovar1[starter] = glyph;
                b.initOutUnicodeProps(starter);
                continue;
            }
        }
        b.nextGlyph();
        if (modifiedCcc(b.ovar2[b.outLen - 1]) === 0)
            starter = b.outLen - 1;
    }
    b.sync();
}
