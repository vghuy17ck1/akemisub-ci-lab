const P16 = 65536;
const INV_P16 = 1 / P16;
// 2^i and 2^-i, so the shifts below are table loads and exact multiplications
const POW2 = new Float64Array(64);
const INV_POW2 = new Float64Array(64);
for (let i = 0; i < 64; i++) {
    POW2[i] = 2 ** i;
    INV_POW2[i] = 2 ** -i;
}
/**
 * floor((a * b + (round ? 2^(k-1) : 0)) / 2^k) for int32 a, b and 32 <= k <= 53, without BigInt.
 * Above 53 the rounding term no longer adds exactly in a double.
 * @frameLoop
 */
export function mulShiftRound(a, b, k, round) {
    // With a = ah * 2^16 + al (0 <= al < 2^16) both partial products stay below 2^53.
    const al = a & 0xffff;
    const ah = (a - al) * INV_P16;
    const x = ah * b;
    const y = al * b + (round ? POW2[k - 1] : 0);
    const yh = Math.floor(y * INV_P16);
    return Math.floor((x + yh) * INV_POW2[k - 16]);
}
/**
 * High 32 bits of the uint32 product u * v.
 * @frameLoop
 */
export function umulhi32(u, v) {
    const ul = u & 0xffff;
    const uh = (u - ul) * INV_P16;
    const x = uh * v;
    const y = ul * v;
    return Math.floor((x + Math.floor(y * INV_P16)) * INV_P16);
}
/**
 * Line scale of add_line in ass_rasterizer.c, for maxAb normalized to [2^31, 2^32).
 * @frameLoop
 */
export function lineScale(maxAb) {
    const s = umulhi32(0x53333333, umulhi32(maxAb, maxAb)) | 0;
    return (s + (0x8810624d - umulhi32(0xbbc6a7ef, maxAb))) | 0;
}
/**
 * RESCALE_AB of c/rasterizer_template.h, before the int16 wrap.
 * @frameLoop
 */
export function rescaleAB(ab, scale, tileOrder) {
    return mulShiftRound(ab, scale, 46 + tileOrder, true);
}
/**
 * RESCALE_C of c/rasterizer_template.h. c is an integer below 2^53 held in a double.
 * @frameLoop
 */
export function rescaleC(c, scale, tileOrder) {
    const shifted = Math.floor(c * INV_POW2[7 + tileOrder]) | 0;
    return mulShiftRound(shifted, scale, 45, true);
}
