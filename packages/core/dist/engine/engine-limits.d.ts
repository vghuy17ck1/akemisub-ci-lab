import type { CacheLimits } from '../raster/cache-limits.js';
/** Cache limits for a device with `deviceMemory` GB, or undefined to keep the defaults. */
export declare function cacheLimitsForDevice(deviceMemory: number | undefined): CacheLimits | undefined;
/** Most raster workers a caller can ask for. */
export declare const MAX_RASTER_WORKERS = 8;
export interface RasterProbe {
    readonly hardwareConcurrency: number | undefined;
    readonly deviceMemory: number | undefined;
    readonly moduleWorkers: boolean;
    readonly transferables: boolean;
}
/**
 * The raster worker count for `'auto'`: capabilities and cores only, no version checks. Measured
 * in docs/research/perf.md: one worker is slower than none, and three beat two even on 4 cores.
 */
export declare function autoRasterWorkers(probe: RasterProbe): number;
