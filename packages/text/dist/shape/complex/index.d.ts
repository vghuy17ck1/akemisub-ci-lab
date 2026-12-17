import type { ShaperKind } from '../script.js';
import { type ComplexShaper } from './shaper.js';
/** The loaded shaper for a kind; the default shaper for kinds not ported. */
export declare function complexShaper(kind: ShaperKind): ComplexShaper;
/** Kinds that have a ported shaper. */
export declare function isPortedShaper(kind: ShaperKind): boolean;
