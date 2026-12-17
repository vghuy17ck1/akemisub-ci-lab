import { lrint } from '@akemisub/text';
import { OUTLINE_MAX, STROKER_PRECISION } from './outline.js';
export const POSITION_PRECISION = 8.0;
export const MAX_PERSP_SCALE = 16.0;
export const SUBPIXEL_ORDER = 3;
const FREXP_BUF = new DataView(new ArrayBuffer(8));
/** @frameLoop */
export function frexpExp(x) {
    if (x === 0 || !Number.isFinite(x))
        return 0;
    FREXP_BUF.setFloat64(0, x < 0 ? -x : x, false);
    const hi = FREXP_BUF.getUint32(0, false);
    const exp = (hi >>> 20) & 0x7ff;
    if (exp === 0) {
        // subnormal
        FREXP_BUF.setFloat64(0, (x < 0 ? -x : x) * 4503599627370496, false);
        const nhi = FREXP_BUF.getUint32(0, false);
        return ((nhi >>> 20) & 0x7ff) - 1022 - 52;
    }
    return exp - 1022;
}
const MAX_EXP = 63;
const POWERS_OF_2 = Float64Array.from({ length: 2 * MAX_EXP + 1 }, (_, i) => 2 ** (i - MAX_EXP));
/** @frameLoop */
export function ldexp(x, exp) {
    if (exp >= -MAX_EXP && exp <= MAX_EXP)
        return x * POWERS_OF_2[exp + MAX_EXP];
    return x * 2 ** exp;
}
export class TransformParams {
    // 3x3 row-major matrix scratch
    m1 = new Float64Array(9);
    m2 = new Float64Array(9);
    m = new Float64Array(9);
    posX = 0;
    posY = 0;
    offsetX = 0;
    offsetY = 0;
    subpixelX = 0;
    subpixelY = 0;
    mx0 = 0;
    mx1 = 0;
    my0 = 0;
    my1 = 0;
    mz0 = 0;
    mz1 = 0;
    // Quantized border parameters
    scaleOrdX = 0;
    scaleOrdY = 0;
    borderX = 0;
    borderY = 0;
}
const RAD = Math.PI / 180;
// the angles of the last glyph, which its neighbours mostly share
let lastFrx = 0;
let sinFrx = 0;
let cosFrx = 1;
let lastFry = 0;
let sinFry = 0;
let cosFry = 1;
let lastFrz = 0;
let sinFrz = 0;
let cosFrz = 1;
// calc_transform_matrix in libass/ass_render.c
/** @frameLoop */
export function calcTransformMatrix(frxDeg, fryDeg, frzDeg, fax, fay, scaleX, scaleY, shiftX, shiftY, asc, posX, posY, blurScaleY, parScaleX, out) {
    if (frxDeg !== lastFrx) {
        lastFrx = frxDeg;
        sinFrx = Math.sin(RAD * frxDeg);
        cosFrx = Math.cos(RAD * frxDeg);
    }
    if (fryDeg !== lastFry) {
        lastFry = fryDeg;
        sinFry = Math.sin(RAD * fryDeg);
        cosFry = Math.cos(RAD * fryDeg);
    }
    if (frzDeg !== lastFrz) {
        lastFrz = frzDeg;
        sinFrz = Math.sin(RAD * frzDeg);
        cosFrz = Math.cos(RAD * frzDeg);
    }
    const sx = -sinFrx;
    const cx = cosFrx;
    const sy = sinFry;
    const cy = cosFry;
    const sz = -sinFrz;
    const cz = cosFrz;
    const fxa = (fax * scaleX) / scaleY;
    const fya = (fay * scaleY) / scaleX;
    const x10 = 1;
    const x11 = fxa;
    const x12 = shiftX + asc * fxa;
    const y10 = fya;
    const y11 = 1;
    const y12 = shiftY;
    const x20 = x10 * cz - y10 * sz;
    const x21 = x11 * cz - y11 * sz;
    const x22 = x12 * cz - y12 * sz;
    const y20 = x10 * sz + y10 * cz;
    const y21 = x11 * sz + y11 * cz;
    const y22 = x12 * sz + y12 * cz;
    const y30 = y20 * cx;
    const y31 = y21 * cx;
    const y32 = y22 * cx;
    const z30 = y20 * sx;
    const z31 = y21 * sx;
    const z32 = y22 * sx;
    const x40 = x20 * cy - z30 * sy;
    const x41 = x21 * cy - z31 * sy;
    const x42 = x22 * cy - z32 * sy;
    const z40 = x20 * sy + z30 * cy;
    const z41 = x21 * sy + z31 * cy;
    const z42 = x22 * sy + z32 * cy + 20000 * blurScaleY;
    const dist = 20000 * blurScaleY;
    const sxPar = dist * parScaleX;
    const ox = posX - shiftX * parScaleX;
    const oy = posY - shiftY;
    out[0] = z40 * ox + x40 * sxPar;
    out[1] = z41 * ox + x41 * sxPar;
    out[2] = z42 * ox + x42 * sxPar;
    out[3] = z40 * oy + y30 * dist;
    out[4] = z41 * oy + y31 * dist;
    out[5] = z42 * oy + y32 * dist;
    out[6] = z40;
    out[7] = z41;
    out[8] = z42;
}
// quantize_transform in libass/ass_render.c (mutates m in place)
/** @frameLoop */
export function quantizeTransform(m, bbox, first, params) {
    const maxVal = 1000000;
    const x0 = (bbox.xMin + bbox.xMax) / 2.0;
    const y0 = (bbox.yMin + bbox.yMax) / 2.0;
    const dx = (bbox.xMax - bbox.xMin) / 2.0 + 64;
    const dy = (bbox.yMax - bbox.yMin) / 2.0 + 64;
    m[2] = m[2] + (m[0] * x0 + m[1] * y0);
    m[5] = m[5] + (m[3] * x0 + m[4] * y0);
    m[8] = m[8] + (m[6] * x0 + m[7] * y0);
    if (m[8] <= 0)
        return false;
    let w = 1 / m[8];
    const c0 = m[2] * w;
    const c1 = m[5] * w;
    m[0] = m[0] - m[6] * c0;
    m[1] = m[1] - m[7] * c0;
    m[3] = m[3] - m[6] * c1;
    m[4] = m[4] - m[7] * c1;
    const delta0 = first ? 0 : params.offsetX;
    const delta1 = first ? 0 : params.offsetY;
    const subStep = 64 >> SUBPIXEL_ORDER;
    const s0 = c0 / subStep - delta0;
    const s1 = c1 / subStep - delta1;
    if (!(Math.abs(s0) < maxVal && Math.abs(s1) < maxVal))
        return false;
    const qr0 = lrint(s0);
    const qr1 = lrint(s1);
    const z0 = m[8] - Math.abs(m[6]) * dx - Math.abs(m[7]) * dy;
    w = 1.0 / POSITION_PRECISION / Math.max(z0, m[8] / MAX_PERSP_SCALE);
    let mul0 = dx * w;
    let mul1 = dy * w;
    const v00 = m[0] * mul0;
    const v01 = m[1] * mul1;
    const v10 = m[3] * mul0;
    const v11 = m[4] * mul1;
    if (!(Math.abs(v00) < maxVal &&
        Math.abs(v01) < maxVal &&
        Math.abs(v10) < maxVal &&
        Math.abs(v11) < maxVal)) {
        return false;
    }
    const qm00 = lrint(v00);
    const qm01 = lrint(v01);
    const qm10 = lrint(v10);
    const qm11 = lrint(v11);
    const qmx = Math.abs(qm00) + Math.abs(qm01);
    const qmy = Math.abs(qm10) + Math.abs(qm11);
    w = POSITION_PRECISION * Math.max(qmx, qmy);
    mul0 *= w;
    mul1 *= w;
    const v20 = m[6] * mul0;
    const v21 = m[7] * mul1;
    if (!(Math.abs(v20) < maxVal && Math.abs(v21) < maxVal))
        return false;
    const qm20 = lrint(v20);
    const qm21 = lrint(v21);
    if (first) {
        params.offsetX = s0 - qr0;
        params.offsetY = s1 - qr1;
    }
    params.posX = qr0 >> SUBPIXEL_ORDER;
    params.posY = qr1 >> SUBPIXEL_ORDER;
    const mask = (1 << SUBPIXEL_ORDER) - 1;
    params.subpixelX = qr0 & mask;
    params.subpixelY = qr1 & mask;
    params.mx0 = qm00;
    params.mx1 = qm01;
    params.my0 = qm10;
    params.my1 = qm11;
    params.mz0 = qm20;
    params.mz1 = qm21;
    return true;
}
// restore_transform in libass/ass_render.c
/** @frameLoop */
export function restoreTransform(bbox, subpixelX, subpixelY, mx0, mx1, my0, my1, mz0, mz1, out) {
    const x0 = (bbox.xMin + bbox.xMax) / 2.0;
    const y0 = (bbox.yMin + bbox.yMax) / 2.0;
    const dx = (bbox.xMax - bbox.xMin) / 2.0 + 64;
    const dy = (bbox.yMax - bbox.yMin) / 2.0 + 64;
    const qx = POSITION_PRECISION / dx;
    const qy = POSITION_PRECISION / dy;
    out[0] = mx0 * qx;
    out[1] = mx1 * qy;
    out[3] = my0 * qx;
    out[4] = my1 * qy;
    const qmx = Math.abs(mx0) + Math.abs(mx1);
    const qmy = Math.abs(my0) + Math.abs(my1);
    const scaleZ = 1.0 / POSITION_PRECISION / Math.max(qmx, qmy);
    out[6] = mz0 * qx * scaleZ;
    out[7] = mz1 * qy * scaleZ;
    out[2] = 0;
    out[5] = 0;
    out[8] = Math.min(1 + Math.abs(out[6]) * dx + Math.abs(out[7]) * dy, MAX_PERSP_SCALE);
    const subStep = 64 >> SUBPIXEL_ORDER;
    const c0 = subpixelX * subStep;
    const c1 = subpixelY * subStep;
    out[0] = out[0] + out[6] * c0;
    out[1] = out[1] + out[7] * c0;
    out[2] = out[2] + out[8] * c0;
    out[3] = out[3] + out[6] * c1;
    out[4] = out[4] + out[7] * c1;
    out[5] = out[5] + out[8] * c1;
    out[2] = out[2] - (out[0] * x0 + out[1] * y0);
    out[5] = out[5] - (out[3] * x0 + out[4] * y0);
    out[8] = out[8] - (out[6] * x0 + out[7] * y0);
}
// Compute border stroke quantization (ass_render.c:1462-1529)
/** @frameLoop */
export function computeBorderStrokeParams(m, m2, bbox, bordX, bordY, out) {
    const dx = (bbox.xMax - bbox.xMin) / 2.0 + (bordX + 64);
    const dy = (bbox.yMax - bbox.yMin) / 2.0 + (bordY + 64);
    const mxx = Math.abs(m[0]);
    const mxy = Math.abs(m[1]);
    const myx = Math.abs(m[3]);
    const myy = Math.abs(m[4]);
    const mzx = Math.abs(m[6]);
    const mzy = Math.abs(m[7]);
    const z0 = m[8] - mzx * dx - mzy * dy;
    let w = 1 / Math.max(z0, m[8] / MAX_PERSP_SCALE);
    const xLim = mxx * dx + mxy * dy;
    const yLim = myx * dx + myy * dy;
    const rz = Math.max(xLim, yLim) * w;
    w *= STROKER_PRECISION / POSITION_PRECISION;
    const scaleOrdX = frexpExp(w * (Math.max(mxx, myx) + mzx * rz));
    const scaleOrdY = frexpExp(w * (Math.max(mxy, myy) + mzy * rz));
    const bxScaled = ldexp(bordX, scaleOrdX);
    const byScaled = ldexp(bordY, scaleOrdY);
    if (!(bxScaled < OUTLINE_MAX && byScaled < OUTLINE_MAX))
        return false;
    const qbx = lrint(bxScaled / STROKER_PRECISION);
    const qby = lrint(byScaled / STROKER_PRECISION);
    out.scaleOrdX = scaleOrdX;
    out.scaleOrdY = scaleOrdY;
    out.borderX = qbx;
    out.borderY = qby;
    if (qbx === 0 && qby === 0)
        return true;
    m[0] = ldexp(m2[0], -scaleOrdX);
    m[1] = ldexp(m2[1], -scaleOrdY);
    m[2] = m2[2];
    m[3] = ldexp(m2[3], -scaleOrdX);
    m[4] = ldexp(m2[4], -scaleOrdY);
    m[5] = m2[5];
    m[6] = ldexp(m2[6], -scaleOrdX);
    m[7] = ldexp(m2[7], -scaleOrdY);
    m[8] = m2[8];
    return true;
}
// Adding and subtracting 1.5 * 2^52 rounds half to even like C lrint, for |v| below 2^51
const ROUND_EVEN = 6755399441055744;
// ass_outline_transform_2d in libass/ass_outline.c
/** @frameLoop */
export function transformOutline2d(dst, src, m) {
    dst.clear();
    if (src.nPoints === 0)
        return true;
    if (!dst.hasCapacity(src.nPoints, src.nSegments)) {
        // frame-loop-ignore: grows only when the scratch outline is too small, as ass_outline_alloc does
        dst.ensure(src.nPoints, src.nSegments);
    }
    const m00 = m[0];
    const m01 = m[1];
    const m02 = m[2];
    const m10 = m[3];
    const m11 = m[4];
    const m12 = m[5];
    const spx = src.pointsX;
    const spy = src.pointsY;
    const dpx = dst.pointsX;
    const dpy = dst.pointsY;
    const n = src.nPoints;
    for (let i = 0; i < n; i++) {
        const x = spx[i];
        const y = spy[i];
        const vx = m00 * x + m01 * y + m02;
        const vy = m10 * x + m11 * y + m12;
        if (!(Math.abs(vx) < OUTLINE_MAX && Math.abs(vy) < OUTLINE_MAX)) {
            dst.clear();
            return false;
        }
        dpx[i] = vx + ROUND_EVEN - ROUND_EVEN;
        dpy[i] = vy + ROUND_EVEN - ROUND_EVEN;
    }
    const ss = src.segments;
    const ds = dst.segments;
    const ns = src.nSegments;
    for (let i = 0; i < ns; i++)
        ds[i] = ss[i];
    dst.nPoints = n;
    dst.nSegments = ns;
    return true;
}
// ass_outline_transform_3d in libass/ass_outline.c
/** @frameLoop */
export function transformOutline3d(dst, src, m) {
    dst.clear();
    if (src.nPoints === 0)
        return true;
    if (!dst.hasCapacity(src.nPoints, src.nSegments)) {
        // frame-loop-ignore: grows only when the scratch outline is too small, as ass_outline_alloc does
        dst.ensure(src.nPoints, src.nSegments);
    }
    const m00 = m[0];
    const m01 = m[1];
    const m02 = m[2];
    const m10 = m[3];
    const m11 = m[4];
    const m12 = m[5];
    const m20 = m[6];
    const m21 = m[7];
    const m22 = m[8];
    const spx = src.pointsX;
    const spy = src.pointsY;
    const dpx = dst.pointsX;
    const dpy = dst.pointsY;
    const n = src.nPoints;
    for (let i = 0; i < n; i++) {
        const x = spx[i];
        const y = spy[i];
        const vz = m20 * x + m21 * y + m22;
        const w = 1 / Math.max(vz, 0.1);
        const vx = (m00 * x + m01 * y + m02) * w;
        const vy = (m10 * x + m11 * y + m12) * w;
        if (!(Math.abs(vx) < OUTLINE_MAX && Math.abs(vy) < OUTLINE_MAX)) {
            dst.clear();
            return false;
        }
        dpx[i] = vx + ROUND_EVEN - ROUND_EVEN;
        dpy[i] = vy + ROUND_EVEN - ROUND_EVEN;
    }
    const ss = src.segments;
    const ds = dst.segments;
    const ns = src.nSegments;
    for (let i = 0; i < ns; i++)
        ds[i] = ss[i];
    dst.nPoints = n;
    dst.nSegments = ns;
    return true;
}
// ass_outline_update_min_transformed_x in libass/ass_outline.c
/** @frameLoop */
export function updateMinTransformedX(outline, m, minX) {
    const m00 = m[0];
    const m01 = m[1];
    const m02 = m[2];
    const m20 = m[6];
    const m21 = m[7];
    const m22 = m[8];
    const px = outline.pointsX;
    const py = outline.pointsY;
    const n = outline.nPoints;
    let best = minX;
    for (let i = 0; i < n; i++) {
        const x = px[i];
        const y = py[i];
        const z = m20 * x + m21 * y + m22;
        const tx = (m00 * x + m01 * y + m02) / Math.max(z, 0.1);
        if (Number.isNaN(tx))
            continue;
        const clamped = tx < -OUTLINE_MAX ? -OUTLINE_MAX : tx > OUTLINE_MAX ? OUTLINE_MAX : tx;
        const ix = lrint(clamped);
        if (ix < best)
            best = ix;
    }
    return best;
}
