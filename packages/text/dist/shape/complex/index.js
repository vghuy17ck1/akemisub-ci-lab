import { ShaperNotLoadedError } from '../../errors.js';
import { loadedShapers, PORTED_SHAPERS } from './loader.js';
import { DEFAULT_SHAPER } from './shaper.js';
/** The loaded shaper for a kind; the default shaper for kinds not ported. */
export function complexShaper(kind) {
    if (kind === 'default')
        return DEFAULT_SHAPER;
    const shaper = loadedShapers.get(kind);
    if (shaper)
        return shaper;
    if (PORTED_SHAPERS.includes(kind))
        throw new ShaperNotLoadedError(kind);
    return DEFAULT_SHAPER;
}
/** Kinds that have a ported shaper. */
export function isPortedShaper(kind) {
    return kind === 'default' || PORTED_SHAPERS.includes(kind);
}
