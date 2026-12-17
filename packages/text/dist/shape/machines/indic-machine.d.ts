import { type SyllableScratch } from './scratch.js';
/** Syllable types (the low four bits of a syllable value). */
export declare const INDIC_CONSONANT_SYLLABLE = 0;
export declare const INDIC_VOWEL_SYLLABLE = 1;
export declare const INDIC_STANDALONE_CLUSTER = 2;
export declare const INDIC_SYMBOL_CLUSTER = 3;
export declare const INDIC_BROKEN_CLUSTER = 4;
export declare const INDIC_NON_INDIC_CLUSTER = 5;
/**
 * Splits `categories[0..length)` (Indic categories) into syllables and writes the syllable serial
 * (high four bits) and type (low four bits) of each position to `syllables`. Returns true when
 * a broken cluster was found.
 *
 * @frameLoop
 */
export declare function findSyllablesIndic(categories: Uint8Array, length: number, syllables: Uint8Array, scratch: SyllableScratch): boolean;
