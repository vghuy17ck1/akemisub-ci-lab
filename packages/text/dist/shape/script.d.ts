import { type Direction } from './buffer.js';
/** OpenType script tags to try for a script, most specific first. */
export declare function scriptTags(script: number): number[];
/** Horizontal direction a script is written in; invalid when it has none of its own. */
export declare function scriptDirection(script: number): Direction;
export type ShaperKind = 'default' | 'arabic' | 'thai' | 'hangul' | 'hebrew' | 'indic' | 'khmer' | 'myanmar' | 'myanmar-zawgyi' | 'use';
/**
 * The shaper HarfBuzz picks for a script (hb_ot_shaper_categorize). `gsubScript` is the script
 * tag chosen in GSUB, 0 for none.
 */
export declare function shaperKind(script: number, horizontal: boolean, gsubScript: number): ShaperKind;
