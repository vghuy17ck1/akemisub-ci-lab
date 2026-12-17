// Reimplemented from FreeType ftoutln.c (FT_Outline_EmboldenXY, FT_Outline_Get_Orientation)
// and ftcalc.c (FT_Vector_NormLen). No FreeType code is included.
import { mulFix } from '@akemisub/text';
export const ORIENTATION_TRUETYPE = 0;
export const ORIENTATION_POSTSCRIPT = 1;
export const ORIENTATION_NONE = 2;
export function glyphOutlineOrientation(outline) {
    if (outline.pointCount <= 0 || outline.contourCount <= 0)
        return ORIENTATION_TRUETYPE;
    const x = outline.x;
    const y = outline.y;
    const ends = outline.contourEnds;
    let area = 0;
    let first = 0;
    for (let c = 0; c < outline.contourCount; c++) {
        const last = ends[c];
        let prevX = x[last];
        let prevY = y[last];
        for (let i = first; i <= last; i++) {
            const curX = x[i];
            const curY = y[i];
            area += (curY - prevY) * (curX + prevX);
            prevX = curX;
            prevY = curY;
        }
        first = last + 1;
    }
    if (area > 0)
        return ORIENTATION_POSTSCRIPT;
    if (area < 0)
        return ORIENTATION_TRUETYPE;
    return ORIENTATION_NONE;
}
function ftMulDivSmall(a, b, c) {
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
    const q = c === 0 ? 0x7fffffff : Math.floor((a * b + (c >>> 1)) / c);
    return sign < 0 ? -q : q;
}
const normLen = { nx: 0, ny: 0, len: 0 };
// Reimplemented from FreeType ftcalc.c FT_Vector_NormLen. Writes into the shared `normLen`.
function ftVectorNormLen(vx, vy) {
    let sx = 1;
    let sy = 1;
    let x = vx;
    let y = vy;
    if (x < 0) {
        x = -x;
        sx = -1;
    }
    if (y < 0) {
        y = -y;
        sy = -1;
    }
    x >>>= 0;
    y >>>= 0;
    if (x === 0) {
        normLen.nx = 0;
        normLen.ny = y > 0 ? sy * 0x10000 : 0;
        normLen.len = y;
        return normLen;
    }
    if (y === 0) {
        normLen.nx = x > 0 ? sx * 0x10000 : 0;
        normLen.ny = 0;
        normLen.len = x;
        return normLen;
    }
    let l = (x > y ? x + (y >>> 1) : y + (x >>> 1)) >>> 0;
    const msb = 31 - Math.clz32(l);
    let shift = 31 - msb;
    shift -= 15 + (l >= 0xaaaaaaaa >>> shift ? 1 : 0);
    if (shift > 0) {
        x = (x << shift) >>> 0;
        y = (y << shift) >>> 0;
        l = (x > y ? x + (y >>> 1) : y + (x >>> 1)) >>> 0;
    }
    else if (shift < 0) {
        const r = -shift;
        x >>>= r;
        y >>>= r;
        l >>>= r;
    }
    let z = (0x10000 - (l | 0)) | 0;
    let u = (x + ((Math.imul(x, z) + 0x8000) >> 16)) >>> 0;
    let v = (y + ((Math.imul(y, z) + 0x8000) >> 16)) >>> 0;
    do {
        const sq = (Math.imul(u, u) + Math.imul(v, v)) | 0;
        z = (-sq + 0x10000) >> 17;
        u = (u + ((Math.imul(u, z) + 0x8000) >> 16)) >>> 0;
        v = (v + ((Math.imul(v, z) + 0x8000) >> 16)) >>> 0;
    } while (z > 1);
    normLen.nx = sx * (u | 0);
    normLen.ny = sy * (v | 0);
    const dot = (Math.imul(u, x) + Math.imul(v, y)) | 0;
    l = (0x10000 + Math.trunc(dot / 0x10000)) >>> 0;
    if (shift > 0) {
        l = (l + (1 << (shift - 1))) >>> shift;
    }
    else if (shift < 0) {
        l = (l << -shift) >>> 0;
    }
    normLen.len = l;
    return normLen;
}
// Keeps the products of mulFixSmall in range: the strength and the edge length stay below this
const SMALL_LENGTH = 0x40000;
// mulFix in int32 math, exact when |b| < 2^22 and |a * b| < 2^37
function mulFixSmall(a, b) {
    const x = Math.imul(a >> 8, b);
    const y = Math.imul(a & 255, b) + 0x8000 - ((a ^ b) >>> 31);
    return (x + (y >> 8)) >> 8;
}
// Reimplemented from FreeType ftoutln.c FT_Outline_EmboldenXY
export function emboldenGlyphOutline(outline, strength) {
    const xstrength = Math.trunc(strength / 2);
    const ystrength = xstrength;
    if (xstrength === 0 && ystrength === 0)
        return;
    const orientation = glyphOutlineOrientation(outline);
    if (orientation === ORIENTATION_NONE)
        return;
    const smallStrength = xstrength < SMALL_LENGTH && xstrength > -SMALL_LENGTH;
    const px = outline.x;
    const py = outline.y;
    const ends = outline.contourEnds;
    let last = -1;
    for (let c = 0; c < outline.contourCount; c++) {
        const first = last + 1;
        last = ends[c];
        let inX = 0;
        let inY = 0;
        let anchorX = 0;
        let anchorY = 0;
        let lIn = 0;
        let lAnchor = 0;
        for (let i = last, j = first, k = -1; j !== i && i !== k; j = j < last ? j + 1 : first) {
            let outX;
            let outY;
            let lOut;
            if (j !== k) {
                const dx = px[j] - px[i];
                const dy = py[j] - py[i];
                const n = ftVectorNormLen(dx, dy);
                outX = n.nx;
                outY = n.ny;
                lOut = n.len;
                if (lOut === 0)
                    continue;
            }
            else {
                outX = anchorX;
                outY = anchorY;
                lOut = lAnchor;
            }
            if (lIn !== 0) {
                if (k < 0) {
                    k = i;
                    anchorX = inX;
                    anchorY = inY;
                    lAnchor = lIn;
                }
                let d = mulFixSmall(inX, outX) + mulFixSmall(inY, outY);
                let shiftX = 0;
                let shiftY = 0;
                if (d > -0xf000) {
                    d = d + 0x10000;
                    shiftX = inY + outY;
                    shiftY = inX + outX;
                    if (orientation === ORIENTATION_TRUETYPE) {
                        shiftX = -shiftX;
                    }
                    else {
                        shiftY = -shiftY;
                    }
                    let q = mulFixSmall(outX, inY) - mulFixSmall(outY, inX);
                    if (orientation === ORIENTATION_TRUETYPE)
                        q = -q;
                    const l = Math.min(lIn, lOut);
                    // the strength is the same on both axes, so one test decides both shifts
                    const strengthQ = smallStrength ? mulFixSmall(q, xstrength) : mulFix(xstrength, q);
                    const lengthD = l < SMALL_LENGTH ? mulFixSmall(d, l) : mulFix(l, d);
                    if (strengthQ <= lengthD) {
                        shiftX = ftMulDivSmall(shiftX, xstrength, d);
                        shiftY = ftMulDivSmall(shiftY, xstrength, d);
                    }
                    else {
                        shiftX = ftMulDivSmall(shiftX, l, q);
                        shiftY = ftMulDivSmall(shiftY, l, q);
                    }
                }
                for (; i !== j; i = i < last ? i + 1 : first) {
                    px[i] = px[i] + xstrength + shiftX;
                    py[i] = py[i] + ystrength + shiftY;
                }
            }
            else {
                i = j;
            }
            inX = outX;
            inY = outY;
            lIn = lOut;
        }
    }
}
