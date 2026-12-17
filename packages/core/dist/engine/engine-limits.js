const LOW_MEMORY_GB = 2;
const LOW_MEMORY_GLYPHS = 1000;
const LOW_MEMORY_BITMAP_MB = 32;
/** Cache limits for a device with `deviceMemory` GB, or undefined to keep the defaults. */
export function cacheLimitsForDevice(deviceMemory) {
    if (deviceMemory === undefined || deviceMemory > LOW_MEMORY_GB)
        return undefined;
    return { glyphMax: LOW_MEMORY_GLYPHS, bitmapMaxMegabytes: LOW_MEMORY_BITMAP_MB };
}
/** Most raster workers a caller can ask for. */
export const MAX_RASTER_WORKERS = 8;
const AUTO_MIN_CORES = 4;
const AUTO_WORKERS = 3;
/**
 * The raster worker count for `'auto'`: capabilities and cores only, no version checks. Measured
 * in docs/research/perf.md: one worker is slower than none, and three beat two even on 4 cores.
 */
export function autoRasterWorkers(probe) {
    const cores = probe.hardwareConcurrency;
    if (!probe.moduleWorkers || !probe.transferables)
        return 0;
    if (cores === undefined || cores < AUTO_MIN_CORES)
        return 0;
    if (probe.deviceMemory !== undefined && probe.deviceMemory <= LOW_MEMORY_GB)
        return 0;
    return AUTO_WORKERS;
}
