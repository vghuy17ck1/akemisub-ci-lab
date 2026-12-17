export type ColorLevels = 'TV' | 'PC';
export type ColorSpace = `${'BT.601' | 'BT.709' | 'BT.2020' | 'SMPTE240M' | 'FCC'} ${ColorLevels}`;
/** Column-major 3x3 matrix, then the R, G, B offsets. */
export declare const IDENTITY_COLOR_MATRIX: readonly number[];
/**
 * The matrix that turns the colors of a script with libass YCbCr Matrix `trackMatrix` into the
 * colors of a video in `video`. Identity for `None`, unknown matrices and an unknown video.
 */
export declare function colorConversion(trackMatrix: number, video: ColorSpace | undefined): readonly number[];
/** Converts a libass 0xRRGGBBAA color, keeping the alpha byte. @frameLoop */
export declare function convertColor(color: number, m: readonly number[]): number;
