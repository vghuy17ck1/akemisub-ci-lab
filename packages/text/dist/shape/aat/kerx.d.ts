import { type KerxSubtable } from '../../aat.js';
import type { ApplyContext } from '../apply.js';
import type { ShapeFont } from '../font.js';
/** The font's kerx subtables; empty when it has none or the table is unreadable. */
export declare function kerxSubtables(font: ShapeFont): readonly KerxSubtable[];
/**
 * Applies the kerx table. `ctx` is a GPOS apply context borrowed for its glyph iterator.
 *
 * @param kernMask mask of the kern feature
 * @param requestedKerning false when the user turned kerning off; state machines still run
 */
export declare function applyKerx(ctx: ApplyContext, font: ShapeFont, kernMask: number, requestedKerning: boolean): void;
