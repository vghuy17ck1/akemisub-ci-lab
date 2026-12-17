import { transformOutline2d, transformOutline3d } from '../geometry/transform.js';
import { LINES_BAD, LINES_OK } from '../kernels/kernel-types.js';
/**
 * The first half of ass_outline_to_bitmap in ass_bitmap.c: flattens the outlines and sets the
 * position and size of the bitmap from the bounding box. The pixels are made by `fillBitmap`.
 * outline1 may be empty.
 * @returns false for an empty or oversized outline, bm is then empty
 * @frameLoop
 */
export function shapeBitmap(rst, bm, outline0, outline1) {
    bm.w = 0;
    bm.h = 0;
    if (!rst.setOutline(outline0, false) || !rst.setOutline(outline1, true))
        return false;
    return sizeBitmap(rst, bm);
}
/**
 * Transforms two cached outlines with `m`, flattens them and sizes the bitmap: the kernel does both
 * steps in one call, else TypeScript transforms into `scratch0` and `scratch1` first.
 * @returns false for an empty or oversized outline, bm is then empty
 * @frameLoop
 */
export function shapeSource(rst, bm, src0, src1, m, persp, scratch0, scratch1) {
    const status = rst.shape(src0, src1, m, persp);
    if (status === LINES_OK) {
        bm.w = 0;
        bm.h = 0;
        return sizeBitmap(rst, bm);
    }
    if (status === LINES_BAD) {
        bm.w = 0;
        bm.h = 0;
        return false;
    }
    // libass ignores transform failures: the failed outline is left empty.
    if (persp) {
        transformOutline3d(scratch0, src0, m);
        transformOutline3d(scratch1, src1, m);
    }
    else {
        transformOutline2d(scratch0, src0, m);
        transformOutline2d(scratch1, src1, m);
    }
    return shapeBitmap(rst, bm, scratch0, scratch1);
}
/**
 * Sets the position and size of the bitmap from the bounding box of the lines `rst` holds.
 * @returns false for an empty or oversized outline
 * @frameLoop
 */
export function sizeBitmap(rst, bm) {
    const bbox = rst.bbox;
    if (bbox.xMin > bbox.xMax || bbox.yMin > bbox.yMax)
        return false;
    // enlarge by 1/64th of pixel to bypass slow rasterizer path, add 1 pixel for shift_bitmap
    const xMin = (bbox.xMin - 1) >> 6;
    const yMin = (bbox.yMin - 1) >> 6;
    const w = ((bbox.xMax + 127) >> 6) - xMin;
    const h = ((bbox.yMax + 127) >> 6) - yMin;
    const mask = rst.tileMask;
    if (w < 0 || h < 0 || w > 0x7fffffff - mask || h > 0x7fffffff - mask)
        return false;
    const tileW = (w + mask) & ~mask;
    const tileH = (h + mask) & ~mask;
    if (!bm.setSize(tileW, tileH))
        return false;
    bm.left = xMin;
    bm.top = yMin;
    return true;
}
/**
 * The second half of ass_outline_to_bitmap: scan converts the lines `rst` holds into the bitmap
 * that `shapeBitmap` sized.
 * @frameLoop
 */
export function fillBitmap(rst, bm) {
    bm.allocate();
    rst.fill(bm.buffer, bm.left, bm.top, bm.stride, bm.h, bm.stride);
}
/**
 * ass_outline_to_bitmap in ass_bitmap.c. outline1 may be empty.
 * @returns false for an empty or oversized outline, bm is then empty
 * @frameLoop
 */
export function outlineToBitmap(rst, bm, outline0, outline1) {
    if (!shapeBitmap(rst, bm, outline0, outline1))
        return false;
    fillBitmap(rst, bm);
    return true;
}
