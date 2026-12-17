import { type Buffer, type Direction } from './buffer.js';
import type { ShapeFont } from './font.js';
/** Rewrites mark classes into positions for `positionMarks`. */
export declare function recategorizeMarks(b: Buffer): void;
/**
 * Places marks from glyph boxes. `horizontalDir` is the direction ligature components run in.
 */
export declare function positionMarks(font: ShapeFont, b: Buffer, horizontalDir: Direction, adjustOffsets: boolean): void;
/** Gives the Unicode fixed-width spaces their widths when the font lacks them. */
export declare function fallbackSpaces(font: ShapeFont, b: Buffer): void;
