import { type Buffer } from './buffer.js';
import type { ShapeFont } from './font.js';
import type { ShapePlan } from './plan.js';
/** Decomposes, reorders marks and recomposes, guided by what the font can show. */
export declare function normalize(plan: ShapePlan, font: ShapeFont, b: Buffer): void;
