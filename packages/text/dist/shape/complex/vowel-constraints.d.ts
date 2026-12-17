import { type Buffer } from '../buffer.js';
import type { ShapeFont } from '../font.js';
import type { ShapePlan } from '../plan.js';
/** Inserts a dotted circle where the vowel `a` is followed by a sign that would form another vowel. */
export declare function preprocessVowelConstraints(plan: ShapePlan, _font: ShapeFont, b: Buffer): void;
