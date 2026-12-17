import { type Buffer } from './buffer.js';
import type { ShapeFont } from './font.js';
import { type Feature } from './plan.js';
/**
 * Shapes the buffer's text in place: code points become glyph ids with positions. The buffer's
 * direction must be set; its script picks the font's script table.
 */
export declare function shape(font: ShapeFont, buffer: Buffer, features?: readonly Feature[]): void;
