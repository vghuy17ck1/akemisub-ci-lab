import { type ApplyContext } from '../apply.js';
import { type Buffer } from '../buffer.js';
import type { ShapeFont } from '../font.js';
export declare function satAdd(a: number, b: number): number;
/**
 * Applies a pair kerning value, split across the two glyphs unless it is cross-stream, in which
 * case only the second glyph moves.
 */
export declare function applyPairKerning(b: Buffer, i: number, j: number, kern: number, horizontal: boolean, crossStream: boolean): void;
/**
 * Kerns each pair of neighbouring glyphs (marks skipped) that carries the kern mask. `kerning`
 * gives the value in font units. kern and kerx differ in where they resume after a glyph with no
 * partner.
 */
export declare function kernPairs(ctx: ApplyContext, font: ShapeFont, kernMask: number, crossStream: boolean, kerning: (left: number, right: number) => number, resumeAfterGap: boolean): void;
/** Marks every glyph as attached to the one before it (or after, backward), for cross-stream. */
export declare function attachAllInChain(b: Buffer): void;
/**
 * Applies the kern table. `ctx` is a GPOS apply context borrowed for its glyph iterator.
 *
 * @param kernMask mask of the kern feature
 * @param requestedKerning false when the user turned kerning off; the state machine still runs
 */
export declare function applyKern(ctx: ApplyContext, font: ShapeFont, kernOffset: number, kernMask: number, requestedKerning: boolean): void;
/**
 * Applies one kerning value to a glyph of the stack: a cross-stream value moves an attached glyph,
 * another kerns the advance. CoreText applies kern, cross-stream or not, only when no earlier
 * subtable did.
 */
export declare function kernGlyph(b: Buffer, idx: number, v: number, scaled: number, cross: boolean, kernMask: number): void;
