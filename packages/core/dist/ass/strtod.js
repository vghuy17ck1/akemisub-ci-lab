// Ported from libass/ass_strtod.c (Tcl strtod, Regents of UC / Sun / Oleg Oshmyan).
const MAX_EXPONENT = 511;
const DBL_MAX_10_EXP = 308;
const DBL_MIN_10_EXP = -307;
const POWERS_OF_10 = [10.0, 100.0, 1.0e4, 1.0e8, 1.0e16, 1.0e32, 1.0e64, 1.0e128, 1.0e256];
const NEG_POW_OF_10 = [0.1, 0.01, 1.0e-4, 1.0e-8, 1.0e-16, 1.0e-32, 1.0e-64, 1.0e-128, 1.0e-256];
export function isAssSpace(code) {
    return (code === 0x20 ||
        code === 0x09 ||
        code === 0x0a ||
        code === 0x0b ||
        code === 0x0c ||
        code === 0x0d);
}
export function isAssDigit(code) {
    return code >= 0x30 && code <= 0x39;
}
export function assStrtod(str, startPos = 0) {
    const len = str.length;
    let p = startPos;
    while (p < len && isAssSpace(str.charCodeAt(p))) {
        p += 1;
    }
    let sign = false;
    if (p < len && str.charCodeAt(p) === 0x2d) {
        sign = true;
        p += 1;
    }
    else if (p < len && str.charCodeAt(p) === 0x2b) {
        p += 1;
    }
    let decPt = -1;
    let leadZeros = -1;
    let mantSize = 0;
    for (;; mantSize += 1) {
        const c = p < len ? str.charCodeAt(p) : -1;
        if (!isAssDigit(c)) {
            if (c !== 0x2e || decPt !== -1) {
                break;
            }
            decPt = mantSize;
        }
        else if (c !== 0x30 && leadZeros === -1) {
            leadZeros = mantSize;
        }
        p += 1;
    }
    if (leadZeros === -1) {
        leadZeros = mantSize;
    }
    const pExp = p;
    p -= mantSize - leadZeros;
    if (decPt === -1) {
        decPt = mantSize;
    }
    else {
        mantSize -= 1;
        if (decPt < leadZeros) {
            leadZeros -= 1;
        }
    }
    if (mantSize - leadZeros > 18) {
        mantSize = leadZeros + 18;
    }
    let fracExpSign;
    let fracExp;
    if (decPt < mantSize) {
        fracExpSign = true;
        fracExp = mantSize - decPt;
    }
    else {
        fracExpSign = false;
        fracExp = decPt - mantSize;
    }
    if (mantSize === 0) {
        return { value: sign ? -0.0 : 0.0, nextPos: startPos };
    }
    mantSize -= leadZeros;
    let m = mantSize;
    let frac1 = 0;
    for (; m > 9; m -= 1) {
        let c = str.charCodeAt(p);
        p += 1;
        if (c === 0x2e) {
            c = str.charCodeAt(p);
            p += 1;
        }
        frac1 = 10 * frac1 + (c - 0x30);
    }
    let frac2 = 0;
    for (; m > 0; m -= 1) {
        let c = str.charCodeAt(p);
        p += 1;
        if (c === 0x2e) {
            c = str.charCodeAt(p);
            p += 1;
        }
        frac2 = 10 * frac2 + (c - 0x30);
    }
    let fraction = 1.0e9 * frac1 + frac2;
    p = pExp;
    let exp = 0;
    let expSign = false;
    let expOverflowed = false;
    const expChar = p < len ? str.charCodeAt(p) : -1;
    if (expChar === 0x45 || expChar === 0x65) {
        p += 1;
        if (p < len && str.charCodeAt(p) === 0x2d) {
            expSign = true;
            p += 1;
        }
        else {
            if (p < len && str.charCodeAt(p) === 0x2b) {
                p += 1;
            }
            expSign = false;
        }
        let expLimit;
        if (expSign === fracExpSign) {
            if (MAX_EXPONENT < fracExp) {
                expLimit = 0;
            }
            else {
                expLimit = Math.trunc((MAX_EXPONENT - fracExp) / 10);
            }
        }
        else {
            expLimit = Math.trunc(fracExp / 10) + Math.trunc(((fracExp % 10) + MAX_EXPONENT) / 10);
        }
        while (p < len && isAssDigit(str.charCodeAt(p))) {
            if (exp > expLimit) {
                while (p < len && isAssDigit(str.charCodeAt(p))) {
                    p += 1;
                }
                expOverflowed = true;
                break;
            }
            exp = exp * 10 + (str.charCodeAt(p) - 0x30);
            p += 1;
        }
        if (!expOverflowed) {
            if (expSign === fracExpSign) {
                exp = fracExp + exp;
            }
            else if (fracExp <= exp) {
                exp = exp - fracExp;
            }
            else {
                exp = fracExp - exp;
                expSign = fracExpSign;
            }
        }
    }
    else {
        exp = fracExp;
        expSign = fracExpSign;
    }
    if (expOverflowed || exp > MAX_EXPONENT) {
        exp = MAX_EXPONENT;
    }
    let table = POWERS_OF_10;
    if (exp > DBL_MAX_10_EXP && expSign) {
        if (exp > -DBL_MIN_10_EXP) {
            exp -= mantSize;
            let dblExp = 1.0;
            for (let idx = 0; mantSize !== 0; mantSize >>= 1, idx += 1) {
                if ((mantSize & 1) !== 0) {
                    dblExp *= POWERS_OF_10[idx];
                }
            }
            fraction /= dblExp;
        }
        table = NEG_POW_OF_10;
        expSign = false;
    }
    let dblExp = 1.0;
    for (let idx = 0; exp !== 0; exp >>= 1, idx += 1) {
        if ((exp & 1) !== 0) {
            dblExp *= table[idx];
        }
    }
    if (expSign) {
        fraction /= dblExp;
    }
    else {
        fraction *= dblExp;
    }
    return { value: sign ? -fraction : fraction, nextPos: p };
}
// 10^0 to 10^22, which a double holds exactly
export const EXACT_POWERS_OF_10 = [
    1, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15, 1e16, 1e17,
    1e18, 1e19, 1e20, 1e21, 1e22,
];
/**
 * The value of `assStrtod(str, startPos).value`, without the result object. A number of up to 15
 * digits with no exponent is an exact integer divided by an exact power of ten, which is what
 * assStrtod computes for it, so that case is done here and the rest goes to assStrtod.
 */
export function assStrtodValue(str, startPos = 0) {
    const len = str.length;
    let p = startPos;
    while (p < len && isAssSpace(str.charCodeAt(p)))
        p++;
    let negative = false;
    const first = p < len ? str.charCodeAt(p) : -1;
    if (first === 0x2d) {
        negative = true;
        p++;
    }
    else if (first === 0x2b) {
        p++;
    }
    let mantissa = 0;
    let digits = 0;
    let fractionDigits = 0;
    let seenPoint = false;
    for (; p < len; p++) {
        const c = str.charCodeAt(p);
        if (c >= 0x30 && c <= 0x39) {
            mantissa = mantissa * 10 + (c - 0x30);
            digits++;
            if (seenPoint)
                fractionDigits++;
        }
        else if (c === 0x2e && !seenPoint) {
            seenPoint = true;
        }
        else {
            break;
        }
    }
    const next = p < len ? str.charCodeAt(p) : -1;
    if (digits === 0 || digits > 15 || next === 0x45 || next === 0x65) {
        // rare forms (an exponent, many digits, no digits) take the general path
        return assStrtod(str, startPos).value;
    }
    const value = fractionDigits === 0 ? mantissa : mantissa / EXACT_POWERS_OF_10[fractionDigits];
    return negative ? -value : value;
}
export function assAtof(str, startPos = 0) {
    return assStrtod(str, startPos).value;
}
