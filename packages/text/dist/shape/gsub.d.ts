import { type ApplyContext } from './apply.js';
/** Applies one GSUB subtable at the current glyph, whose coverage index is `index`. */
export declare function applyGsub(ctx: ApplyContext, type: number, subtable: number, index: number): boolean;
