import type { ShaperKind } from '../script.js';
import type { ComplexShaper } from './shaper.js';
export declare const loadedShapers: Map<ShaperKind, ComplexShaper>;
/** Kinds that have a ported shaper besides the default one. */
export declare const PORTED_SHAPERS: readonly ShaperKind[];
/** Loads the shaper for a kind. Kinds without a ported shaper need nothing. */
export declare function loadShaper(kind: ShaperKind): Promise<void>;
