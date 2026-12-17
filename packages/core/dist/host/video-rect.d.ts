export type ObjectFit = 'contain' | 'cover' | 'fill' | 'none' | 'scale-down';
/** One axis of `object-position`: a share of the free space, or a length. */
export interface AxisPosition {
    /** A percentage (0.5 is 50%) when `percent`, else CSS px. */
    value: number;
    percent: boolean;
}
export interface ObjectPosition {
    x: AxisPosition;
    y: AxisPosition;
}
/** A rectangle in CSS px. */
export interface VideoRect {
    x: number;
    y: number;
    width: number;
    height: number;
}
export declare function centeredPosition(): ObjectPosition;
/** The computed `object-fit`, `contain` (the default of a video) for anything else. */
export declare function parseObjectFit(value: string): ObjectFit;
/**
 * Reads a computed `object-position`, like `50% 50%` or `10px 20px`. A value this does not know,
 * such as a `calc()`, becomes the center.
 */
export declare function parseObjectPosition(value: string, out: ObjectPosition): ObjectPosition;
/**
 * The rectangle a video fills in the content box of its element, like the browser lays it out for
 * `object-fit` and `object-position`. Coordinates are relative to the content box. `cover` and
 * `none` can give a rectangle larger than the box, with negative x or y.
 * A video of unknown size (0) fills the box.
 * @frameLoop
 */
export declare function videoRect(out: VideoRect, boxWidth: number, boxHeight: number, videoWidth: number, videoHeight: number, fit: ObjectFit, position: ObjectPosition): VideoRect;
/** Pixel size of a canvas that covers a rectangle. */
export interface RenderSize {
    width: number;
    height: number;
}
/**
 * The canvas backing size for a CSS size: `devicePixelRatio` times the size, scaled down (aspect
 * kept) when it is taller than `maxRenderHeight`. Never below 1 px.
 * @frameLoop
 */
export declare function renderSize(out: RenderSize, cssWidth: number, cssHeight: number, dpr: number, maxRenderHeight: number): RenderSize;
