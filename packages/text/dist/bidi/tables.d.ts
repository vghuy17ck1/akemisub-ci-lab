/**
 * Bidi_Class of a code point, as a BC_* value.
 *
 * @frameLoop
 */
export declare function bidiClass(cp: number): number;
/**
 * Bracket identity of a code point: the canonical opening bracket of its pair, positive for an
 * opening bracket and negative for a closing one. 0 when the code point is not a paired bracket.
 *
 * @frameLoop
 */
export declare function bidiBracket(cp: number): number;
