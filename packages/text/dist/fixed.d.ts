/** C `lrint` in the default rounding mode: round half to even. */
export declare function lrint(x: number): number;
/** `(int16_t)` cast. */
export declare function toInt16(v: number): number;
/** FT_MulFix: `(a * b + 0x8000 - (a * b < 0)) >> 16`, exact for any int32 pair. */
export declare function mulFix(a: number, b: number): number;
/** FT_DivFix: sign-magnitude `((a << 16) + (b >> 1)) / b`, 0x7fffffff when b is 0. */
export declare function divFix(a: number, b: number): number;
/** FT_MulDiv: sign-magnitude `(a * b + c / 2) / c`, 0x7fffffff when c is 0. */
export declare function mulDiv(a: number, b: number, c: number): number;
/** FT_PIX_ROUND on a 26.6 value. */
export declare function pixRound(v: number): number;
