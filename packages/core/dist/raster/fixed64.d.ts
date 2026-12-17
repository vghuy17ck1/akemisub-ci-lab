/**
 * floor((a * b + (round ? 2^(k-1) : 0)) / 2^k) for int32 a, b and 32 <= k <= 53, without BigInt.
 * Above 53 the rounding term no longer adds exactly in a double.
 * @frameLoop
 */
export declare function mulShiftRound(a: number, b: number, k: number, round: boolean): number;
/**
 * High 32 bits of the uint32 product u * v.
 * @frameLoop
 */
export declare function umulhi32(u: number, v: number): number;
/**
 * Line scale of add_line in ass_rasterizer.c, for maxAb normalized to [2^31, 2^32).
 * @frameLoop
 */
export declare function lineScale(maxAb: number): number;
/**
 * RESCALE_AB of c/rasterizer_template.h, before the int16 wrap.
 * @frameLoop
 */
export declare function rescaleAB(ab: number, scale: number, tileOrder: number): number;
/**
 * RESCALE_C of c/rasterizer_template.h. c is an integer below 2^53 held in a double.
 * @frameLoop
 */
export declare function rescaleC(c: number, scale: number, tileOrder: number): number;
