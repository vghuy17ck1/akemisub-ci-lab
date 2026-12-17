// Indic syllable machine, ported from HarfRust (e55117d) ot/shaper/indic_machine.rs, which is
// Ragel output of indic_machine.rl. The state tables are in indic-data.ts.
import { INDIC_CHAR_CLASS, INDIC_COND_ACTIONS, INDIC_COND_TARGS, INDIC_EOF_TRANS, INDIC_FROM_STATE_ACTIONS, INDIC_INDEX_DEFAULTS, INDIC_INDEX_OFFSETS, INDIC_INDICES, INDIC_START, INDIC_TO_STATE_ACTIONS, INDIC_TRANS_KEYS, } from './indic-data.js';
import { MAX_SYLLABLE_LOOKAHEAD, markSyllable } from './scratch.js';
/** Syllable types (the low four bits of a syllable value). */
export const INDIC_CONSONANT_SYLLABLE = 0;
export const INDIC_VOWEL_SYLLABLE = 1;
export const INDIC_STANDALONE_CLUSTER = 2;
export const INDIC_SYMBOL_CLUSTER = 3;
export const INDIC_BROKEN_CLUSTER = 4;
export const INDIC_NON_INDIC_CLUSTER = 5;
const CATEGORY_NONE = 255; // no rule continues with it
/**
 * Splits `categories[0..length)` (Indic categories) into syllables and writes the syllable serial
 * (high four bits) and type (low four bits) of each position to `syllables`. Returns true when
 * a broken cluster was found.
 *
 * @frameLoop
 */
export function findSyllablesIndic(categories, length, syllables, scratch) {
    let cs = INDIC_START;
    let ts = 0;
    let te = 0;
    let act = 0;
    let p = 0;
    let trans = 0;
    let serial = 1;
    let broken = false;
    scratch.begin(length);
    for (;;) {
        if (INDIC_FROM_STATE_ACTIONS[cs] === 10)
            ts = p;
        if (p === length) {
            const eofTrans = INDIC_EOF_TRANS[cs];
            if (eofTrans > 0)
                trans = eofTrans - 1;
        }
        else {
            const keys = cs << 1;
            let category = categories[p];
            if (p - Math.max(ts, te) >= MAX_SYLLABLE_LOOKAHEAD && scratch.isDoomedRevisit(p, ts, cs)) {
                category = CATEGORY_NONE;
            }
            if (category <= 57 && category >= 1) {
                const cls = INDIC_CHAR_CLASS[category - 1];
                const low = INDIC_TRANS_KEYS[keys];
                if (cls <= INDIC_TRANS_KEYS[keys + 1] && cls >= low) {
                    trans = INDIC_INDICES[INDIC_INDEX_OFFSETS[cs] + cls - low];
                }
                else {
                    trans = INDIC_INDEX_DEFAULTS[cs];
                }
            }
            else {
                trans = INDIC_INDEX_DEFAULTS[cs];
            }
        }
        cs = INDIC_COND_TARGS[trans];
        switch (INDIC_COND_ACTIONS[trans]) {
            case 2:
                te = p + 1;
                break;
            case 11:
                te = p + 1;
                serial = markSyllable(syllables, length, ts, te, serial, INDIC_NON_INDIC_CLUSTER);
                break;
            case 14:
                te = p;
                p--;
                serial = markSyllable(syllables, length, ts, te, serial, INDIC_CONSONANT_SYLLABLE);
                break;
            case 15:
                te = p;
                p--;
                serial = markSyllable(syllables, length, ts, te, serial, INDIC_VOWEL_SYLLABLE);
                break;
            case 18:
                te = p;
                p--;
                serial = markSyllable(syllables, length, ts, te, serial, INDIC_STANDALONE_CLUSTER);
                break;
            case 20:
                te = p;
                p--;
                serial = markSyllable(syllables, length, ts, te, serial, INDIC_SYMBOL_CLUSTER);
                break;
            case 16:
                te = p;
                p--;
                serial = markSyllable(syllables, length, ts, te, serial, INDIC_BROKEN_CLUSTER);
                broken = true;
                break;
            case 17:
                te = p;
                p--;
                serial = markSyllable(syllables, length, ts, te, serial, INDIC_NON_INDIC_CLUSTER);
                break;
            case 1:
                p = te - 1;
                serial = markSyllable(syllables, length, ts, te, serial, INDIC_CONSONANT_SYLLABLE);
                break;
            case 3:
                p = te - 1;
                serial = markSyllable(syllables, length, ts, te, serial, INDIC_VOWEL_SYLLABLE);
                break;
            case 7:
                p = te - 1;
                serial = markSyllable(syllables, length, ts, te, serial, INDIC_STANDALONE_CLUSTER);
                break;
            case 8:
                p = te - 1;
                serial = markSyllable(syllables, length, ts, te, serial, INDIC_SYMBOL_CLUSTER);
                break;
            case 4:
                p = te - 1;
                serial = markSyllable(syllables, length, ts, te, serial, INDIC_BROKEN_CLUSTER);
                broken = true;
                break;
            case 6:
                // Longest match chosen between rules that ended at the same time.
                if (act === 1) {
                    p = te - 1;
                    serial = markSyllable(syllables, length, ts, te, serial, INDIC_CONSONANT_SYLLABLE);
                }
                else if (act === 5 || act === 7) {
                    p = te - 1;
                    serial = markSyllable(syllables, length, ts, te, serial, INDIC_NON_INDIC_CLUSTER);
                }
                else if (act === 6) {
                    p = te - 1;
                    serial = markSyllable(syllables, length, ts, te, serial, INDIC_BROKEN_CLUSTER);
                    broken = true;
                }
                break;
            case 19:
                te = p + 1;
                act = 1;
                break;
            case 13:
                te = p + 1;
                act = 5;
                break;
            case 5:
                te = p + 1;
                act = 6;
                break;
            case 12:
                te = p + 1;
                act = 7;
                break;
            default:
                break;
        }
        // The machine ends after the end-of-input transition.
        if (p === length)
            break;
        if (INDIC_TO_STATE_ACTIONS[cs] === 9)
            ts = 0;
        p++;
    }
    return broken;
}
