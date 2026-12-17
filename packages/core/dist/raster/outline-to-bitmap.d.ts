import type { AssOutline } from '../geometry/outline.js';
import type { Bitmap } from './bitmap.js';
import type { Rasterizer } from './rasterizer.js';
/**
 * The first half of ass_outline_to_bitmap in ass_bitmap.c: flattens the outlines and sets the
 * position and size of the bitmap from the bounding box. The pixels are made by `fillBitmap`.
 * outline1 may be empty.
 * @returns false for an empty or oversized outline, bm is then empty
 * @frameLoop
 */
export declare function shapeBitmap(rst: Rasterizer, bm: Bitmap, outline0: AssOutline, outline1: AssOutline): boolean;
/**
 * Transforms two cached outlines with `m`, flattens them and sizes the bitmap: the kernel does both
 * steps in one call, else TypeScript transforms into `scratch0` and `scratch1` first.
 * @returns false for an empty or oversized outline, bm is then empty
 * @frameLoop
 */
export declare function shapeSource(rst: Rasterizer, bm: Bitmap, src0: AssOutline, src1: AssOutline, m: Float64Array, persp: boolean, scratch0: AssOutline, scratch1: AssOutline): boolean;
/**
 * Sets the position and size of the bitmap from the bounding box of the lines `rst` holds.
 * @returns false for an empty or oversized outline
 * @frameLoop
 */
export declare function sizeBitmap(rst: Rasterizer, bm: Bitmap): boolean;
/**
 * The second half of ass_outline_to_bitmap: scan converts the lines `rst` holds into the bitmap
 * that `shapeBitmap` sized.
 * @frameLoop
 */
export declare function fillBitmap(rst: Rasterizer, bm: Bitmap): void;
/**
 * ass_outline_to_bitmap in ass_bitmap.c. outline1 may be empty.
 * @returns false for an empty or oversized outline, bm is then empty
 * @frameLoop
 */
export declare function outlineToBitmap(rst: Rasterizer, bm: Bitmap, outline0: AssOutline, outline1: AssOutline): boolean;
