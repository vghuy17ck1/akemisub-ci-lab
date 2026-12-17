import type { ShapeFont } from '../font.js';
import { type Feature } from '../plan.js';
/** Chain flags over a cluster range; `clusterLast` is inclusive. */
export interface RangeFlags {
    readonly flags: number;
    readonly clusterFirst: number;
    readonly clusterLast: number;
}
/** Per morx chain, its flags for each cluster range in order. */
export type AatMap = RangeFlags[][];
/** Compiles the chain flags for `features` (hb_aat_map_builder_t::compile). */
export declare function compileAatMap(font: ShapeFont, language: string, features: readonly Feature[]): AatMap;
