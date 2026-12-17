// Universal Shaping Engine syllable machine, ported from HarfRust (e55117d)
// ot/shaper/use_machine.rs and machine_cursor.rs. The state tables are in use-data.ts.
import { MAX_SYLLABLE_LOOKAHEAD, markSyllable } from './scratch.js';
import { USE_CHAR_CLASS, USE_COND_ACTIONS, USE_COND_TARGS, USE_EOF_TRANS, USE_FROM_STATE_ACTIONS, USE_INDEX_DEFAULTS, USE_INDEX_OFFSETS, USE_INDICES, USE_START, USE_TO_STATE_ACTIONS, USE_TRANS_KEYS, } from './use-data.js';
/** Syllable types (the low four bits of a syllable value). */
export const USE_INDEPENDENT_CLUSTER = 0;
export const USE_VIRAMA_TERMINATED_CLUSTER = 1;
export const USE_SAKOT_TERMINATED_CLUSTER = 2;
export const USE_STANDARD_CLUSTER = 3;
export const USE_NUMBER_JOINER_TERMINATED_CLUSTER = 4;
export const USE_NUMERAL_CLUSTER = 5;
export const USE_SYMBOL_CLUSTER = 6;
export const USE_HIEROGLYPH_CLUSTER = 7;
export const USE_BROKEN_CLUSTER = 8;
export const USE_NON_CLUSTER = 9;
/** USE categories the machine reads outside its tables (use_table.rs). */
export const USE_CATEGORY_CGJ = 6;
export const USE_CATEGORY_ZWNJ = 14;
const CATEGORY_NONE = 255; // no rule continues with it
const MAX_CATEGORY = 56;
// HarfRust's machine cursor: positions that `included` rejects are skipped when the machine steps.
/** @frameLoop */
function nextIncluded(included, length, p) {
    for (let q = p + 1; q < length; q++)
        if (included[q] === 1)
            return q;
    return length;
}
/** @frameLoop */
function previousIncluded(included, p) {
    for (let q = p - 1; q >= 0; q--)
        if (included[q] === 1)
            return q;
    return 0;
}
/**
 * Splits `categories[0..length)` (USE categories) into syllables and writes the syllable serial
 * (high four bits) and type (low four bits) of each position to `syllables`. `isMark` holds 1
 * for each position whose character has a Unicode mark general category. Returns true when a
 * broken cluster was found.
 *
 * @frameLoop
 */
export function findSyllablesUse(categories, isMark, length, syllables, scratch) {
    scratch.begin(length);
    // frame-loop-ignore: grows only when the text is longer than any before
    scratch.ensureIncluded(length);
    const included = scratch.included;
    // A CGJ is skipped, and so is a ZWNJ before a mark (the first non-CGJ character after it).
    let nextNonCgj = -1;
    for (let i = length - 1; i >= 0; i--) {
        const c = categories[i];
        let keep = 1;
        if (c === USE_CATEGORY_CGJ)
            keep = 0;
        else if (c === USE_CATEGORY_ZWNJ && nextNonCgj >= 0 && isMark[nextNonCgj] === 1)
            keep = 0;
        included[i] = keep;
        if (c !== USE_CATEGORY_CGJ)
            nextNonCgj = i;
    }
    const start = nextIncluded(included, length, -1);
    let cs = USE_START;
    let p = start;
    let ts = start;
    let te = start;
    let act = 0;
    let trans = 0;
    let serial = 1;
    let broken = false;
    for (;;) {
        if (USE_FROM_STATE_ACTIONS[cs] === 3)
            ts = p;
        if (p === length) {
            const eofTrans = USE_EOF_TRANS[cs];
            if (eofTrans > 0)
                trans = eofTrans - 1;
        }
        else {
            const keys = cs << 1;
            const inds = USE_INDEX_OFFSETS[cs];
            let category = categories[p];
            if (p - Math.max(ts, te) >= MAX_SYLLABLE_LOOKAHEAD && scratch.isDoomedRevisit(p, ts, cs)) {
                category = CATEGORY_NONE;
            }
            if (category <= MAX_CATEGORY) {
                const cls = USE_CHAR_CLASS[category];
                const low = USE_TRANS_KEYS[keys];
                if (cls <= USE_TRANS_KEYS[keys + 1] && cls >= low) {
                    trans = USE_INDICES[inds + cls - low];
                }
                else {
                    trans = USE_INDEX_DEFAULTS[cs];
                }
            }
            else {
                trans = USE_INDEX_DEFAULTS[cs];
            }
        }
        cs = USE_COND_TARGS[trans];
        switch (USE_COND_ACTIONS[trans]) {
            case 7:
                te = nextIncluded(included, length, p);
                break;
            case 16:
                te = nextIncluded(included, length, p);
                serial = markSyllable(syllables, length, ts, te, serial, USE_VIRAMA_TERMINATED_CLUSTER);
                break;
            case 14:
                te = nextIncluded(included, length, p);
                serial = markSyllable(syllables, length, ts, te, serial, USE_SAKOT_TERMINATED_CLUSTER);
                break;
            case 12:
                te = nextIncluded(included, length, p);
                serial = markSyllable(syllables, length, ts, te, serial, USE_STANDARD_CLUSTER);
                break;
            case 20:
                te = nextIncluded(included, length, p);
                serial = markSyllable(syllables, length, ts, te, serial, USE_NUMBER_JOINER_TERMINATED_CLUSTER);
                break;
            case 18:
                te = nextIncluded(included, length, p);
                serial = markSyllable(syllables, length, ts, te, serial, USE_NUMERAL_CLUSTER);
                break;
            case 10:
                te = nextIncluded(included, length, p);
                serial = markSyllable(syllables, length, ts, te, serial, USE_SYMBOL_CLUSTER);
                break;
            case 25:
                te = nextIncluded(included, length, p);
                serial = markSyllable(syllables, length, ts, te, serial, USE_HIEROGLYPH_CLUSTER);
                break;
            case 5:
                te = nextIncluded(included, length, p);
                serial = markSyllable(syllables, length, ts, te, serial, USE_BROKEN_CLUSTER);
                broken = true;
                break;
            case 4:
                te = nextIncluded(included, length, p);
                serial = markSyllable(syllables, length, ts, te, serial, USE_NON_CLUSTER);
                break;
            case 15:
                te = p;
                p = previousIncluded(included, p);
                serial = markSyllable(syllables, length, ts, te, serial, USE_VIRAMA_TERMINATED_CLUSTER);
                break;
            case 13:
                te = p;
                p = previousIncluded(included, p);
                serial = markSyllable(syllables, length, ts, te, serial, USE_SAKOT_TERMINATED_CLUSTER);
                break;
            case 11:
                te = p;
                p = previousIncluded(included, p);
                serial = markSyllable(syllables, length, ts, te, serial, USE_STANDARD_CLUSTER);
                break;
            case 19:
                te = p;
                p = previousIncluded(included, p);
                serial = markSyllable(syllables, length, ts, te, serial, USE_NUMBER_JOINER_TERMINATED_CLUSTER);
                break;
            case 17:
                te = p;
                p = previousIncluded(included, p);
                serial = markSyllable(syllables, length, ts, te, serial, USE_NUMERAL_CLUSTER);
                break;
            case 9:
                te = p;
                p = previousIncluded(included, p);
                serial = markSyllable(syllables, length, ts, te, serial, USE_SYMBOL_CLUSTER);
                break;
            case 24:
                te = p;
                p = previousIncluded(included, p);
                serial = markSyllable(syllables, length, ts, te, serial, USE_HIEROGLYPH_CLUSTER);
                break;
            case 21:
                te = p;
                p = previousIncluded(included, p);
                serial = markSyllable(syllables, length, ts, te, serial, USE_BROKEN_CLUSTER);
                broken = true;
                break;
            case 23:
                te = p;
                p = previousIncluded(included, p);
                serial = markSyllable(syllables, length, ts, te, serial, USE_NON_CLUSTER);
                break;
            case 1:
                p = previousIncluded(included, te);
                serial = markSyllable(syllables, length, ts, te, serial, USE_SYMBOL_CLUSTER);
                break;
            case 22:
                // Longest match chosen between rules that ended at the same time.
                if (act === 8) {
                    p = previousIncluded(included, te);
                    serial = markSyllable(syllables, length, ts, te, serial, USE_NON_CLUSTER);
                }
                else if (act === 9) {
                    p = previousIncluded(included, te);
                    serial = markSyllable(syllables, length, ts, te, serial, USE_BROKEN_CLUSTER);
                    broken = true;
                }
                break;
            case 6:
                te = nextIncluded(included, length, p);
                act = 8;
                break;
            case 8:
                te = nextIncluded(included, length, p);
                act = 9;
                break;
            default:
                break;
        }
        // The machine ends after the end-of-input transition.
        if (p === length)
            break;
        if (USE_TO_STATE_ACTIONS[cs] === 2)
            ts = start;
        p = nextIncluded(included, length, p);
    }
    return broken;
}
