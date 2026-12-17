// Myanmar syllable machine, ported from HarfRust (e55117d) ot/shaper/myanmar_machine.rs, which
// is Ragel output of myanmar_machine.rl. The state tables are in myanmar-data.ts.
import { MYANMAR_CHAR_CLASS, MYANMAR_COND_ACTIONS, MYANMAR_COND_TARGS, MYANMAR_EOF_TRANS, MYANMAR_FROM_STATE_ACTIONS, MYANMAR_INDEX_DEFAULTS, MYANMAR_INDEX_OFFSETS, MYANMAR_INDICES, MYANMAR_START, MYANMAR_TO_STATE_ACTIONS, MYANMAR_TRANS_KEYS, } from './myanmar-data.js';
import { markSyllable } from './scratch.js';
/** Syllable types (the low four bits of a syllable value). */
export const MYANMAR_CONSONANT_SYLLABLE = 0;
export const MYANMAR_PUNCTUATION_CLUSTER = 1;
export const MYANMAR_BROKEN_CLUSTER = 2;
export const MYANMAR_NON_MYANMAR_CLUSTER = 3;
/**
 * Splits `categories[0..length)` (Myanmar categories) into syllables and writes the syllable
 * serial (high four bits) and type (low four bits) of each position to `syllables`. Returns true
 * when a broken cluster was found. The grammar has no unbounded look-ahead, so there is no memo.
 *
 * @frameLoop
 */
export function findSyllablesMyanmar(categories, length, syllables) {
    let cs = MYANMAR_START;
    let ts = 0;
    let te = 0;
    let act = 0;
    let p = 0;
    let trans = 0;
    let serial = 1;
    let broken = false;
    for (;;) {
        if (MYANMAR_FROM_STATE_ACTIONS[cs] === 2)
            ts = p;
        if (p === length) {
            const eofTrans = MYANMAR_EOF_TRANS[cs];
            if (eofTrans > 0)
                trans = eofTrans - 1;
        }
        else {
            const keys = cs << 1;
            const category = categories[p];
            if (category <= 57 && category >= 1) {
                const cls = MYANMAR_CHAR_CLASS[category - 1];
                const low = MYANMAR_TRANS_KEYS[keys];
                if (cls <= MYANMAR_TRANS_KEYS[keys + 1] && cls >= low) {
                    trans = MYANMAR_INDICES[MYANMAR_INDEX_OFFSETS[cs] + cls - low];
                }
                else {
                    trans = MYANMAR_INDEX_DEFAULTS[cs];
                }
            }
            else {
                trans = MYANMAR_INDEX_DEFAULTS[cs];
            }
        }
        cs = MYANMAR_COND_TARGS[trans];
        switch (MYANMAR_COND_ACTIONS[trans]) {
            case 8:
                te = p + 1;
                serial = markSyllable(syllables, length, ts, te, serial, MYANMAR_CONSONANT_SYLLABLE);
                break;
            case 4:
            case 3:
                te = p + 1;
                serial = markSyllable(syllables, length, ts, te, serial, MYANMAR_NON_MYANMAR_CLUSTER);
                break;
            case 10:
                te = p + 1;
                serial = markSyllable(syllables, length, ts, te, serial, MYANMAR_BROKEN_CLUSTER);
                broken = true;
                break;
            case 7:
                te = p;
                p--;
                serial = markSyllable(syllables, length, ts, te, serial, MYANMAR_CONSONANT_SYLLABLE);
                break;
            case 9:
                te = p;
                p--;
                serial = markSyllable(syllables, length, ts, te, serial, MYANMAR_BROKEN_CLUSTER);
                broken = true;
                break;
            case 12:
                te = p;
                p--;
                serial = markSyllable(syllables, length, ts, te, serial, MYANMAR_NON_MYANMAR_CLUSTER);
                break;
            case 11:
                // Longest match chosen between rules that ended at the same time.
                if (act === 2) {
                    p = te - 1;
                    serial = markSyllable(syllables, length, ts, te, serial, MYANMAR_NON_MYANMAR_CLUSTER);
                }
                else if (act === 3) {
                    p = te - 1;
                    serial = markSyllable(syllables, length, ts, te, serial, MYANMAR_BROKEN_CLUSTER);
                    broken = true;
                }
                break;
            case 6:
                te = p + 1;
                act = 2;
                break;
            case 5:
                te = p + 1;
                act = 3;
                break;
            default:
                break;
        }
        // The machine ends after the end-of-input transition.
        if (p === length)
            break;
        if (MYANMAR_TO_STATE_ACTIONS[cs] === 1)
            ts = 0;
        p++;
    }
    return broken;
}
