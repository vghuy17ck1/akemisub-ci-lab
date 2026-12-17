// Integer math with the exact rounding of FreeType's ftcalc.c and C casts.
/** C `lrint` in the default rounding mode: round half to even. */
export function lrint(x) {
    const r = Math.round(x);
    return r - x === 0.5 && r % 2 !== 0 ? r - 1 : r;
}
/** `(int16_t)` cast. */
export function toInt16(v) {
    return (v << 16) >> 16;
}
/** FT_MulFix: `(a * b + 0x8000 - (a * b < 0)) >> 16`, exact for any int32 pair. */
export function mulFix(a, b) {
    const bh = Math.floor(b / 65536);
    const bl = b - bh * 65536;
    const negative = (a < 0 && b > 0) || (a > 0 && b < 0);
    return a * bh + Math.floor((a * bl + 0x8000 - (negative ? 1 : 0)) / 65536);
}
/** FT_DivFix: sign-magnitude `((a << 16) + (b >> 1)) / b`, 0x7fffffff when b is 0. */
export function divFix(a, b) {
    let sign = 1;
    if (a < 0) {
        a = -a;
        sign = -sign;
    }
    if (b < 0) {
        b = -b;
        sign = -sign;
    }
    const q = b === 0 ? 0x7fffffff : Math.floor((a * 65536 + Math.floor(b / 2)) / b) >>> 0;
    return sign < 0 ? -q : q;
}
/** FT_MulDiv: sign-magnitude `(a * b + c / 2) / c`, 0x7fffffff when c is 0. */
export function mulDiv(a, b, c) {
    let sign = 1;
    if (a < 0) {
        a = -a;
        sign = -sign;
    }
    if (b < 0) {
        b = -b;
        sign = -sign;
    }
    if (c < 0) {
        c = -c;
        sign = -sign;
    }
    const q = c === 0 ? 0x7fffffff : Number((BigInt(a) * BigInt(b) + BigInt(c >> 1)) / BigInt(c));
    return sign < 0 ? -q : q;
}
/** FT_PIX_ROUND on a 26.6 value. */
export function pixRound(v) {
    return Math.floor((v + 32) / 64) * 64;
}
