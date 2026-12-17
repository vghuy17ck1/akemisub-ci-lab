import { type AssOutline, type AssRect } from './outline.js';
export declare const POSITION_PRECISION = 8;
export declare const MAX_PERSP_SCALE = 16;
export declare const SUBPIXEL_ORDER = 3;
/** @frameLoop */
export declare function frexpExp(x: number): number;
/** @frameLoop */
export declare function ldexp(x: number, exp: number): number;
export declare class TransformParams {
    readonly m1: Float64Array<ArrayBuffer>;
    readonly m2: Float64Array<ArrayBuffer>;
    readonly m: Float64Array<ArrayBuffer>;
    posX: number;
    posY: number;
    offsetX: number;
    offsetY: number;
    subpixelX: number;
    subpixelY: number;
    mx0: number;
    mx1: number;
    my0: number;
    my1: number;
    mz0: number;
    mz1: number;
    scaleOrdX: number;
    scaleOrdY: number;
    borderX: number;
    borderY: number;
}
/** @frameLoop */
export declare function calcTransformMatrix(frxDeg: number, fryDeg: number, frzDeg: number, fax: number, fay: number, scaleX: number, scaleY: number, shiftX: number, shiftY: number, asc: number, posX: number, posY: number, blurScaleY: number, parScaleX: number, out: Float64Array): void;
/** @frameLoop */
export declare function quantizeTransform(m: Float64Array, bbox: AssRect, first: boolean, params: TransformParams): boolean;
/** @frameLoop */
export declare function restoreTransform(bbox: AssRect, subpixelX: number, subpixelY: number, mx0: number, mx1: number, my0: number, my1: number, mz0: number, mz1: number, out: Float64Array): void;
/** @frameLoop */
export declare function computeBorderStrokeParams(m: Float64Array, m2: Float64Array, bbox: AssRect, bordX: number, bordY: number, out: TransformParams): boolean;
/** @frameLoop */
export declare function transformOutline2d(dst: AssOutline, src: AssOutline, m: Float64Array): boolean;
/** @frameLoop */
export declare function transformOutline3d(dst: AssOutline, src: AssOutline, m: Float64Array): boolean;
/** @frameLoop */
export declare function updateMinTransformedX(outline: AssOutline, m: Float64Array, minX: number): number;
