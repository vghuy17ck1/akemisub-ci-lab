// CFF and CFF2 INDEX and DICT parsing, with FreeType's real number rounding (cffparse.c),
// ported from read-fonts (fontations, MIT).
import { malformed } from '../errors.js';
import { divFix, mulDiv } from '../fixed.js';
export class CffIndex {
    count;
    view;
    offSize;
    offsets;
    dataBase;
    /** Absolute offset just past the INDEX. */
    end;
    constructor(view, at, cff2, table) {
        this.view = view;
        if (at + (cff2 ? 4 : 2) > view.byteLength)
            throw malformed(table, 'INDEX is truncated');
        this.count = cff2 ? view.getUint32(at) : view.getUint16(at);
        const head = at + (cff2 ? 4 : 2);
        if (this.count === 0) {
            this.offSize = 0;
            this.offsets = head;
            this.dataBase = head;
            this.end = head;
            return;
        }
        this.offSize = view.getUint8(head);
        if (this.offSize < 1 || this.offSize > 4)
            throw malformed(table, 'bad INDEX offset size');
        this.offsets = head + 1;
        this.dataBase = this.offsets + (this.count + 1) * this.offSize - 1;
        if (this.dataBase >= view.byteLength)
            throw malformed(table, 'INDEX is truncated');
        this.end = this.dataBase + this.offset(this.count);
        if (this.end > view.byteLength)
            throw malformed(table, 'INDEX data is truncated');
    }
    /** Absolute start of item i. */
    start(i) {
        return this.dataBase + this.offset(i);
    }
    /** Absolute end of item i. */
    stop(i) {
        return this.dataBase + this.offset(i + 1);
    }
    offset(i) {
        const v = this.view;
        const at = this.offsets + i * this.offSize;
        switch (this.offSize) {
            case 1:
                return v.getUint8(at);
            case 2:
                return v.getUint16(at);
            case 3:
                return (v.getUint16(at) << 8) | v.getUint8(at + 2);
            default:
                return v.getUint32(at);
        }
    }
}
/** Parses a DICT. In CFF2, `blend` keeps only the default-instance values. */
export function parseDict(view, start, end, table, regionCount) {
    const out = [];
    let starts = [];
    let ints = [];
    let fixed = [];
    let p = start;
    while (p < end) {
        const b0 = view.getUint8(p);
        if (b0 <= 24) {
            p++;
            let op = b0;
            if (b0 === 12) {
                if (p >= end)
                    throw malformed(table, 'DICT operator is truncated');
                op = 1200 + view.getUint8(p++);
            }
            if (op === 23) {
                // blend: n default values, then n * regions deltas that are zero at the default instance.
                const n = ints.pop() ?? 0;
                const keep = ints.length - n * regionCount();
                if (n < 0 || keep < n)
                    throw malformed(table, 'blend has too few operands');
                ints.length = keep;
                fixed.length = keep;
                starts.length = keep;
                continue;
            }
            out.push({ op, operandStarts: starts, ints, fixed });
            starts = [];
            ints = [];
            fixed = [];
            continue;
        }
        starts.push(p);
        if (b0 === 30) {
            const r = readReal(view, p + 1, end, table);
            ints.push(fixedToInt(r.value));
            fixed.push(r.value);
            p = r.next;
        }
        else {
            const r = readInt(view, p, end, table);
            ints.push(r.value);
            fixed.push(intToFixed(r.value));
            p = r.next;
        }
    }
    return out;
}
export function findEntry(entries, op) {
    for (const e of entries)
        if (e.op === op)
            return e;
    return undefined;
}
function intToFixed(v) {
    return (v << 16) | 0;
}
function fixedToInt(v) {
    return (v + 0x8000) >> 16;
}
export function readInt(view, p, end, table) {
    const b0 = view.getUint8(p);
    const need = b0 === 28 ? 3 : b0 === 29 ? 5 : b0 >= 247 && b0 <= 254 ? 2 : 1;
    if (p + need > end)
        throw malformed(table, 'operand is truncated');
    if (b0 >= 32 && b0 <= 246)
        return { value: b0 - 139, next: p + 1 };
    if (b0 >= 247 && b0 <= 250) {
        return { value: (b0 - 247) * 256 + view.getUint8(p + 1) + 108, next: p + 2 };
    }
    if (b0 >= 251 && b0 <= 254) {
        return { value: -(b0 - 251) * 256 - view.getUint8(p + 1) - 108, next: p + 2 };
    }
    if (b0 === 28)
        return { value: view.getInt16(p + 1), next: p + 3 };
    if (b0 === 29)
        return { value: view.getInt32(p + 1), next: p + 5 };
    throw malformed(table, `bad operand byte ${b0}`);
}
const POWER_TENS = [1, 10, 100, 1000, 10000, 100000, 1000000, 10000000, 100000000, 1000000000];
const NUMBER_LIMIT = 0xccccccc;
const INTEGER_LIMIT = 0x7fff;
const OVERFLOW = 0x7fffffff;
// cff_parse_real, first half: collect digits and the exponent.
function parseBcd(view, p, end, table) {
    let phase = 0;
    let sign = 1;
    let exponentSign = 1;
    let number = 0;
    let exponent = 0;
    let exponentAdd = 0;
    let integerLen = 0;
    let fractionLen = 0;
    let overflow = false;
    outer: for (;;) {
        if (p >= end)
            throw malformed(table, 'real number is truncated');
        const b = view.getUint8(p++);
        for (let k = 0; k < 2; k++) {
            const nibble = k === 0 ? b >> 4 : b & 0xf;
            if (phase === 0) {
                if (nibble <= 9) {
                    if (number >= NUMBER_LIMIT)
                        exponentAdd++;
                    else if (nibble !== 0 || number !== 0) {
                        number = number * 10 + nibble;
                        integerLen++;
                    }
                }
                else if (nibble === 0xe)
                    sign = -1;
                else if (nibble === 0xa)
                    phase = 1;
                else if (nibble === 0xb)
                    phase = 2;
                else if (nibble === 0xc) {
                    phase = 2;
                    exponentSign = -1;
                }
                else
                    break outer;
            }
            else if (phase === 1) {
                if (nibble <= 9) {
                    if (nibble === 0 && number === 0)
                        exponentAdd--;
                    else if (number < NUMBER_LIMIT && fractionLen < 9) {
                        number = number * 10 + nibble;
                        fractionLen++;
                    }
                }
                else if (nibble === 0xb)
                    phase = 2;
                else if (nibble === 0xc) {
                    phase = 2;
                    exponentSign = -1;
                }
                else
                    break outer;
            }
            else if (nibble <= 9) {
                if (exponent > 1000)
                    overflow = true;
                else
                    exponent = exponent * 10 + nibble;
            }
            else
                break outer;
        }
    }
    const out = {
        error: undefined,
        number,
        sign,
        exponent: exponent * exponentSign,
        exponentAdd,
        integerLen,
        fractionLen,
        next: p,
    };
    if (overflow && number !== 0)
        out.error = exponentSign === -1 ? 0 : (OVERFLOW * sign) | 0;
    return out;
}
/** cff_parse_real without scaling. */
export function readReal(view, p, end, table) {
    const bcd = parseBcd(view, p, end, table);
    return { value: bcdValue(bcd), next: bcd.next };
}
function bcdValue(c) {
    if (c.error !== undefined)
        return c.error;
    let number = c.number;
    if (number === 0)
        return 0;
    const exponent = c.exponent + c.exponentAdd;
    let integerLen = c.integerLen + exponent;
    let fractionLen = c.fractionLen - exponent;
    if (integerLen > 5)
        return OVERFLOW;
    if (integerLen < -5)
        return 0;
    if (integerLen < 0) {
        number = Math.trunc(number / POWER_TENS[-integerLen]);
        fractionLen += integerLen;
        integerLen = 0;
    }
    if (fractionLen === 10) {
        number = Math.trunc(number / 10);
        fractionLen--;
    }
    let result;
    if (fractionLen > 0) {
        const b = POWER_TENS[fractionLen];
        result = Math.trunc(number / b) > INTEGER_LIMIT ? 0 : divFix(number, b);
    }
    else {
        number = Math.imul(number, POWER_TENS[-fractionLen]);
        if (number > INTEGER_LIMIT)
            return OVERFLOW;
        result = number << 16;
    }
    return (result * c.sign) | 0;
}
/** cff_parse_fixed_dynamic: a FontMatrix value and its decimal scaling. */
function readFixedDynamic(view, p, end, table) {
    const b0 = view.getUint8(p);
    if (b0 === 30) {
        const c = parseBcd(view, p + 1, end, table);
        if (c.error !== undefined)
            return [c.error, 0];
        let number = c.number;
        if (number === 0)
            return [0, 0];
        let exponent = c.exponent + c.exponentAdd;
        const fractionLen = c.fractionLen + c.integerLen;
        exponent += c.integerLen;
        let result;
        let scaling;
        if (fractionLen <= 5) {
            if (number > INTEGER_LIMIT) {
                result = divFix(number, 10);
                scaling = exponent - fractionLen + 1;
            }
            else {
                if (exponent > 0) {
                    const newFractionLen = Math.min(exponent, 5);
                    const shift = newFractionLen - fractionLen;
                    if (shift > 0) {
                        exponent -= newFractionLen;
                        number *= POWER_TENS[shift];
                        if (number > INTEGER_LIMIT) {
                            number = Math.trunc(number / 10);
                            exponent++;
                        }
                    }
                    else
                        exponent -= fractionLen;
                }
                else
                    exponent -= fractionLen;
                result = number << 16;
                scaling = exponent;
            }
        }
        else if (Math.trunc(number / POWER_TENS[fractionLen - 5]) > INTEGER_LIMIT) {
            result = divFix(number, POWER_TENS[fractionLen - 4]);
            scaling = exponent - 4;
        }
        else {
            result = divFix(number, POWER_TENS[fractionLen - 5]);
            scaling = exponent - 5;
        }
        return [(result * c.sign) | 0, scaling];
    }
    const num = readInt(view, p, end, table).value;
    if (num <= INTEGER_LIMIT)
        return [num << 16, 0];
    let intLen = 10;
    for (let i = 5; i < POWER_TENS.length; i++) {
        if (num < POWER_TENS[i]) {
            intLen = i;
            break;
        }
    }
    const scaling = num - POWER_TENS[intLen - 5] > INTEGER_LIMIT ? intLen - 4 : intLen - 5;
    return [divFix(num, POWER_TENS[scaling]), scaling];
}
// cff_parse_font_matrix; undefined for an invalid or degenerate matrix.
export function readFontMatrix(view, entry, end, table) {
    if (entry.operandStarts.length < 6)
        return undefined;
    const values = [];
    const scalings = [];
    let maxScaling = -0x80000000;
    let minScaling = 0x7fffffff;
    for (let i = 0; i < 6; i++) {
        const [v, s] = readFixedDynamic(view, entry.operandStarts[i], end, table);
        if (v !== 0) {
            maxScaling = Math.max(maxScaling, s);
            minScaling = Math.min(minScaling, s);
        }
        values.push(v);
        scalings.push(s);
    }
    if (maxScaling < -9 ||
        maxScaling > 0 ||
        maxScaling - minScaling < 0 ||
        maxScaling - minScaling > 9) {
        return undefined;
    }
    for (let i = 0; i < 6; i++) {
        const value = values[i];
        if (value === 0)
            continue;
        const divisor = POWER_TENS[maxScaling - scalings[i]];
        const half = divisor >> 1;
        if (value < 0) {
            values[i] =
                -0x80000000 + half < value
                    ? Math.trunc((value - half) / divisor)
                    : Math.trunc(-0x80000000 / divisor);
        }
        else {
            values[i] =
                0x7fffffff - half > value
                    ? Math.trunc((value + half) / divisor)
                    : Math.trunc(0x7fffffff / divisor);
        }
    }
    if (isDegenerate(values))
        return undefined;
    return { m: values, scale: POWER_TENS[-maxScaling] };
}
// FT_Matrix_Check.
function isDegenerate(m) {
    let xx = m[0];
    let yx = m[1];
    let xy = m[2];
    let yy = m[3];
    const val = Math.abs(xx) | Math.abs(yx) | Math.abs(xy) | Math.abs(yy);
    if (val === 0 || Math.abs(xx) > 0x7fffffff)
        return true;
    const shift = 31 - Math.clz32(val) - 12;
    if (shift > 0) {
        xx >>= shift;
        xy >>= shift;
        yx >>= shift;
        yy >>= shift;
    }
    const temp1 = 32 * Math.abs(xx * yy - xy * yx);
    const temp2 = xx * xx + xy * xy + yx * yx + yy * yy;
    return temp1 <= temp2;
}
/** cffobjs.c: divide by |yy| (or |yx|) so the y scale is 1, and drop fractional offsets. */
export function normalizeMatrix(matrix) {
    const m = matrix.m.slice();
    let scale = matrix.scale;
    const factor = m[3] !== 0 ? Math.abs(m[3]) : Math.abs(m[1]);
    if (factor !== 0x10000) {
        scale = divFix(scale, factor);
        for (let i = 0; i < 6; i++)
            m[i] = divFix(m[i], factor);
    }
    m[4] = m[4] >> 16;
    m[5] = m[5] >> 16;
    return { m, scale };
}
/** Top DICT matrix times a Font DICT matrix (FT_Matrix_Multiply_Scaled), then normalized. */
export function combineMatrix(top, sub) {
    const scaling = top.scale > 1 && sub.scale > 1 ? Math.min(top.scale, sub.scale) : 1;
    const a = top.m;
    const b = sub.m;
    const val = scaling * 0x10000;
    const md = (x, y) => mulDiv(x, y, val);
    const m = [
        md(a[0], b[0]) + md(a[2], b[1]),
        md(a[1], b[0]) + md(a[3], b[1]),
        md(a[0], b[2]) + md(a[2], b[3]),
        md(a[1], b[2]) + md(a[3], b[3]),
        md(b[4], a[0]) + md(b[5], a[2]),
        md(b[4], a[1]) + md(b[5], a[3]),
    ];
    const scale = mulDiv(sub.scale, top.scale, scaling);
    return normalizeMatrix({ m, scale });
}
