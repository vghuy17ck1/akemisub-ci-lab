import { type Feature } from '../shape/plan.js';
/**
 * Script of each code point; Common and Inherited ones take the script before them, or after
 * them at the start of the text (ass_shaper_determine_script).
 */
export declare function determineScripts(text: Uint32Array, length: number, out: Uint32Array): void;
/**
 * Code points HarfBuzz replaces with an invisible zero-width glyph; libass skips them
 * (is_harfbuzz_ignorable, ass_shaper_skip_characters).
 */
export declare function isHarfbuzzIgnorable(cp: number): boolean;
/** ZWNJ and ZWJ, passed as context to the neighbouring run (is_shaping_control). */
export declare function isShapingControl(cp: number): boolean;
/**
 * Language libass shapes a run with when the track sets none (hb_shaper_get_run_language).
 * For other scripts libass uses HarfBuzz's default language, the C locale's "c" in the native
 * references, which maps to no OpenType tag; '' does the same.
 */
export declare function scriptLanguage(script: number): string;
/**
 * The features libass passes to every run (init_features, set_run_features): `vert` and `vkna`
 * for @ fonts, `kern` from the Kerning header, `liga` and `clig` off when spacing is not zero.
 */
export declare function assFeatures(vertical: boolean, hspacing: boolean, kerning: boolean): readonly Feature[];
