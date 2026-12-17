/** Syllable types (the low four bits of a syllable value). */
export declare const MYANMAR_CONSONANT_SYLLABLE = 0;
export declare const MYANMAR_PUNCTUATION_CLUSTER = 1;
export declare const MYANMAR_BROKEN_CLUSTER = 2;
export declare const MYANMAR_NON_MYANMAR_CLUSTER = 3;
/**
 * Splits `categories[0..length)` (Myanmar categories) into syllables and writes the syllable
 * serial (high four bits) and type (low four bits) of each position to `syllables`. Returns true
 * when a broken cluster was found. The grammar has no unbounded look-ahead, so there is no memo.
 *
 * @frameLoop
 */
export declare function findSyllablesMyanmar(categories: Uint8Array, length: number, syllables: Uint8Array): boolean;
