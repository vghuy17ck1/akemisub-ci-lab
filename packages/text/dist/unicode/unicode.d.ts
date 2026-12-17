/** General categories in HarfBuzz order. */
export declare const GC_CONTROL = 0;
export declare const GC_FORMAT = 1;
export declare const GC_UNASSIGNED = 2;
export declare const GC_PRIVATE_USE = 3;
export declare const GC_SURROGATE = 4;
export declare const GC_LOWERCASE_LETTER = 5;
export declare const GC_MODIFIER_LETTER = 6;
export declare const GC_OTHER_LETTER = 7;
export declare const GC_TITLECASE_LETTER = 8;
export declare const GC_UPPERCASE_LETTER = 9;
export declare const GC_SPACING_MARK = 10;
export declare const GC_ENCLOSING_MARK = 11;
export declare const GC_NON_SPACING_MARK = 12;
export declare const GC_DECIMAL_NUMBER = 13;
export declare const GC_LETTER_NUMBER = 14;
export declare const GC_OTHER_NUMBER = 15;
export declare const GC_CONNECT_PUNCTUATION = 16;
export declare const GC_DASH_PUNCTUATION = 17;
export declare const GC_CLOSE_PUNCTUATION = 18;
export declare const GC_FINAL_PUNCTUATION = 19;
export declare const GC_INITIAL_PUNCTUATION = 20;
export declare const GC_OTHER_PUNCTUATION = 21;
export declare const GC_OPEN_PUNCTUATION = 22;
export declare const GC_CURRENCY_SYMBOL = 23;
export declare const GC_MODIFIER_SYMBOL = 24;
export declare const GC_MATH_SYMBOL = 25;
export declare const GC_OTHER_SYMBOL = 26;
export declare const GC_LINE_SEPARATOR = 27;
export declare const GC_PARAGRAPH_SEPARATOR = 28;
export declare const GC_SPACE_SEPARATOR = 29;
export declare function isMarkCategory(gc: number): boolean;
/** Space fallback types (hb_unicode_funcs_t::space_t). */
export declare const SPACE_NOT = 0;
export declare const SPACE_EM = 1;
export declare const SPACE_EM_2 = 2;
export declare const SPACE_EM_3 = 3;
export declare const SPACE_EM_4 = 4;
export declare const SPACE_EM_5 = 5;
export declare const SPACE_EM_6 = 6;
export declare const SPACE_EM_16 = 16;
export declare const SPACE_4_EM_18 = 17;
export declare const SPACE = 18;
export declare const SPACE_FIGURE = 19;
export declare const SPACE_PUNCTUATION = 20;
export declare const SPACE_NARROW = 21;
export declare function generalCategory(cp: number): number;
export declare function combiningClass(cp: number): number;
/** Every ISO 15924 script in the Unicode data, 'Zyyy', 'Zinh' and 'Zzzz' included. */
export declare function unicodeScripts(): string[];
/** Script of a code point as an ISO 15924 tag ('Latn'); 'Zzzz' when unknown. */
export declare function scriptOf(cp: number): number;
export declare const JOINING_U = 0;
export declare const JOINING_L = 1;
export declare const JOINING_R = 2;
export declare const JOINING_D = 3;
export declare const JOINING_GROUP_ALAPH = 4;
export declare const JOINING_GROUP_DALATH_RISH = 5;
export declare const JOINING_T = 6;
/** Not in ArabicShaping.txt: the shaper picks U or T from the general category. */
export declare const JOINING_X = 7;
/** Joining type from ArabicShaping.txt, as HarfBuzz's arabic table stores it. */
export declare function joiningType(cp: number): number;
/** Bidi mirrored code point, or -1. */
export declare function mirroring(cp: number): number;
export declare function isExtendedPictographic(cp: number): boolean;
/** Canonical composition of `a` and `b`, or 0. */
export declare function compose(a: number, b: number): number;
/**
 * One step of canonical decomposition into out[0] and out[1] (0 for a singleton).
 * Returns false when `cp` does not decompose.
 */
export declare function decompose(cp: number, out: Uint32Array): boolean;
export declare function modifiedCombiningClass(cp: number): number;
export declare function isDefaultIgnorable(cp: number): boolean;
export declare function isVariationSelector(cp: number): boolean;
export declare function spaceFallback(cp: number): number;
/** Vertical presentation form used when the font has no `vert` feature, or -1. */
export declare function verticalForm(cp: number): number;
