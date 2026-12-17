import { type SyllableScratch } from './scratch.js';
/** Syllable types (the low four bits of a syllable value). */
export declare const KHMER_CONSONANT_SYLLABLE = 0;
export declare const KHMER_BROKEN_CLUSTER = 1;
export declare const KHMER_NON_KHMER_CLUSTER = 2;
/**
 * Splits `categories[0..length)` (Khmer categories) into syllables and writes the syllable serial
 * (high four bits) and type (low four bits) of each position to `syllables`. Returns true when
 * a broken cluster was found.
 *
 * @frameLoop
 */
export declare function findSyllablesKhmer(categories: Uint8Array, length: number, syllables: Uint8Array, scratch: SyllableScratch): boolean;
