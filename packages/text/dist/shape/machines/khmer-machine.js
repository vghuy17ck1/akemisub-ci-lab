// Khmer syllable machine, ported from HarfRust (e55117d) ot/shaper/khmer_machine.rs, which is
// Ragel output of khmer_machine.rl. The state tables are in khmer-data.ts.
import { KHMER_ACTIONS, KHMER_COND_ACTIONS, KHMER_COND_TARGS, KHMER_EOF_TRANS, KHMER_FROM_STATE_ACTIONS, KHMER_INDEX_OFFSETS, KHMER_KEY_OFFSETS, KHMER_RANGE_LENGTHS, KHMER_SINGLE_LENGTHS, KHMER_START, KHMER_TO_STATE_ACTIONS, KHMER_TRANS_KEYS, } from './khmer-data.js';
import { MAX_SYLLABLE_LOOKAHEAD, markSyllable } from './scratch.js';
/** Syllable types (the low four bits of a syllable value). */
export const KHMER_CONSONANT_SYLLABLE = 0;
export const KHMER_BROKEN_CLUSTER = 1;
export const KHMER_NON_KHMER_CLUSTER = 2;
const CATEGORY_NONE = 255; // no rule continues with it
/**
 * Splits `categories[0..length)` (Khmer categories) into syllables and writes the syllable serial
 * (high four bits) and type (low four bits) of each position to `syllables`. Returns true when
 * a broken cluster was found.
 *
 * @frameLoop
 */
export function findSyllablesKhmer(categories, length, syllables, scratch) {
    let cs = KHMER_START;
    let ts = 0;
    let te = 0;
    let act = 0;
    let p = 0;
    let trans = 0;
    let serial = 1;
    let broken = false;
    scratch.begin(length);
    for (;;) {
        let acts = KHMER_FROM_STATE_ACTIONS[cs];
        let count = KHMER_ACTIONS[acts];
        acts++;
        for (; count > 0; count--, acts++) {
            if (KHMER_ACTIONS[acts] === 1)
                ts = p;
        }
        if (p === length) {
            const eofTrans = KHMER_EOF_TRANS[cs];
            if (eofTrans > 0)
                trans = eofTrans - 1;
        }
        else {
            let category = categories[p];
            if (p - Math.max(ts, te) >= MAX_SYLLABLE_LOOKAHEAD && scratch.isDoomedRevisit(p, ts, cs)) {
                category = CATEGORY_NONE;
            }
            let keys = KHMER_KEY_OFFSETS[cs];
            trans = KHMER_INDEX_OFFSETS[cs];
            let keyLength = KHMER_SINGLE_LENGTHS[cs];
            let found = false;
            if (keyLength > 0) {
                let lower = keys;
                let upper = keys + keyLength - 1;
                for (;;) {
                    if (upper < lower) {
                        keys += keyLength;
                        trans += keyLength;
                        break;
                    }
                    const mid = lower + ((upper - lower) >> 1);
                    const key = KHMER_TRANS_KEYS[mid];
                    if (category < key) {
                        upper = mid - 1;
                    }
                    else if (category > key) {
                        lower = mid + 1;
                    }
                    else {
                        found = true;
                        trans += mid - keys;
                        break;
                    }
                }
            }
            keyLength = KHMER_RANGE_LENGTHS[cs];
            if (!found && keyLength > 0) {
                let lower = keys;
                let upper = keys + (keyLength << 1) - 2;
                for (;;) {
                    if (upper < lower) {
                        trans += keyLength;
                        break;
                    }
                    const mid = lower + (((upper - lower) >> 1) & ~1);
                    if (category < KHMER_TRANS_KEYS[mid]) {
                        upper = mid - 2;
                    }
                    else if (category > KHMER_TRANS_KEYS[mid + 1]) {
                        lower = mid + 2;
                    }
                    else {
                        trans += (mid - keys) >> 1;
                        break;
                    }
                }
            }
        }
        cs = KHMER_COND_TARGS[trans];
        if (KHMER_COND_ACTIONS[trans] !== 0) {
            acts = KHMER_COND_ACTIONS[trans];
            count = KHMER_ACTIONS[acts];
            acts++;
            for (; count > 0; count--, acts++) {
                switch (KHMER_ACTIONS[acts]) {
                    case 2:
                        te = p + 1;
                        break;
                    case 3:
                        act = 2;
                        break;
                    case 4:
                        act = 3;
                        break;
                    case 5:
                        te = p + 1;
                        serial = markSyllable(syllables, length, ts, te, serial, KHMER_NON_KHMER_CLUSTER);
                        break;
                    case 6:
                        te = p;
                        p--;
                        serial = markSyllable(syllables, length, ts, te, serial, KHMER_CONSONANT_SYLLABLE);
                        break;
                    case 7:
                        te = p;
                        p--;
                        serial = markSyllable(syllables, length, ts, te, serial, KHMER_BROKEN_CLUSTER);
                        broken = true;
                        break;
                    case 8:
                        te = p;
                        p--;
                        serial = markSyllable(syllables, length, ts, te, serial, KHMER_NON_KHMER_CLUSTER);
                        break;
                    case 9:
                        p = te - 1;
                        serial = markSyllable(syllables, length, ts, te, serial, KHMER_CONSONANT_SYLLABLE);
                        break;
                    case 10:
                        p = te - 1;
                        serial = markSyllable(syllables, length, ts, te, serial, KHMER_BROKEN_CLUSTER);
                        broken = true;
                        break;
                    case 11:
                        // Longest match chosen between rules that ended at the same time.
                        if (act === 2) {
                            p = te - 1;
                            serial = markSyllable(syllables, length, ts, te, serial, KHMER_BROKEN_CLUSTER);
                            broken = true;
                        }
                        else if (act === 3) {
                            p = te - 1;
                            serial = markSyllable(syllables, length, ts, te, serial, KHMER_NON_KHMER_CLUSTER);
                        }
                        break;
                    default:
                        break;
                }
            }
        }
        // The machine ends after the end-of-input transition.
        if (p === length)
            break;
        acts = KHMER_TO_STATE_ACTIONS[cs];
        count = KHMER_ACTIONS[acts];
        acts++;
        for (; count > 0; count--, acts++) {
            if (KHMER_ACTIONS[acts] === 0)
                ts = 0;
        }
        p++;
    }
    return broken;
}
