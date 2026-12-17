import type { Direction } from './buffer.js';
import type { ShapeFont } from './font.js';
import { type Feature } from './plan.js';
/**
 * Loads the script shaper and the AAT code that shaping a run in this font would use. Await it
 * before shape(); it is cheap once the code is loaded.
 */
export declare function prepareShaping(font: ShapeFont, script: number, direction: Direction, language?: string, _features?: readonly Feature[]): Promise<void>;
