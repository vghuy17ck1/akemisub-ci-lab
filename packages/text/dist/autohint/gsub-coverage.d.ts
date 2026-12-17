import type { Face } from '../face.js';
export declare const STYLE_MASK = 511;
export declare const UNASSIGNED = 511;
export declare const DIGIT_FLAG = 512;
export declare const NON_BASE_FLAG = 1024;
export declare function computeStyleCoverage(face: Face): Uint16Array;
