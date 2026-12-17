import { type ApplyContext } from './apply.js';
import { type Buffer } from './buffer.js';
/** Applies one GPOS subtable at the current glyph, whose coverage index is `index`. */
export declare function applyGpos(ctx: ApplyContext, type: number, subtable: number, index: number): boolean;
/** Clears attachment state before GPOS runs (GPOS::position_start). */
export declare function positionStart(b: Buffer): void;
/** Turns attachment chains into final offsets (GPOS::position_finish_offsets). */
export declare function positionFinishOffsets(b: Buffer): void;
