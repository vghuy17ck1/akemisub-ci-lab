import { type SyllableScratch } from './scratch.js';
/** Syllable types (the low four bits of a syllable value). */
export declare const USE_INDEPENDENT_CLUSTER = 0;
export declare const USE_VIRAMA_TERMINATED_CLUSTER = 1;
export declare const USE_SAKOT_TERMINATED_CLUSTER = 2;
export declare const USE_STANDARD_CLUSTER = 3;
export declare const USE_NUMBER_JOINER_TERMINATED_CLUSTER = 4;
export declare const USE_NUMERAL_CLUSTER = 5;
export declare const USE_SYMBOL_CLUSTER = 6;
export declare const USE_HIEROGLYPH_CLUSTER = 7;
export declare const USE_BROKEN_CLUSTER = 8;
export declare const USE_NON_CLUSTER = 9;
/** USE categories the machine reads outside its tables (use_table.rs). */
export declare const USE_CATEGORY_CGJ = 6;
export declare const USE_CATEGORY_ZWNJ = 14;
/**
 * Splits `categories[0..length)` (USE categories) into syllables and writes the syllable serial
 * (high four bits) and type (low four bits) of each position to `syllables`. `isMark` holds 1
 * for each position whose character has a Unicode mark general category. Returns true when a
 * broken cluster was found.
 *
 * @frameLoop
 */
export declare function findSyllablesUse(categories: Uint8Array, isMark: Uint8Array, length: number, syllables: Uint8Array, scratch: SyllableScratch): boolean;
