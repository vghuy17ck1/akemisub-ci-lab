import { type ApplyContext } from './apply.js';
/** Applies a context subtable at the current glyph, whose coverage index is `index`. */
export declare function applyContext(ctx: ApplyContext, chained: boolean, subtable: number, index: number): boolean;
