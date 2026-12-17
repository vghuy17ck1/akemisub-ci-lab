// Options of the engine (spec 01 section 4) and the checks that make bad values fail early.
import { checkUserStyle } from '../captions/overlay/user-style.js';
import { AkemiSubError } from '../errors/akemisub-error.js';
import { parseFallbackEntries } from '../fonts/index.js';
import { defaultOutlineMax } from '../geometry/outline-cache.js';
import { resolveCacheLimits } from '../raster/cache-limits.js';
import { checkBoolean, checkRendererSettings, } from '../render/renderer-settings.js';
import { MAX_RASTER_WORKERS } from './engine-limits.js';
const COLOR_SPACE = /^(BT\.601|BT\.709|BT\.2020|SMPTE240M|FCC) (TV|PC)$/;
function invalid(name, rule, value) {
    return new AkemiSubError('invalid-argument', `${name} must be ${rule}`, {
        details: { [name]: value },
    });
}
/** Throws `invalid-argument` when `rasterWorkers` is not 'auto' or an integer from 0 to the limit. */
export function checkRasterWorkers(value) {
    if (value === undefined || value === 'auto')
        return;
    if (!Number.isInteger(value) || value < 0 || value > MAX_RASTER_WORKERS) {
        throw invalid('rasterWorkers', `'auto' or an integer from 0 to ${MAX_RASTER_WORKERS}`, value);
    }
}
/** Throws `invalid-argument` for a bad `nativeFallback`. */
export function checkNativeFallback(value) {
    if (value === undefined || typeof value === 'boolean')
        return;
    if (value === null || typeof value !== 'object') {
        throw invalid('nativeFallback', 'a boolean or an options object', value);
    }
    for (const key of ['behindSeconds', 'aheadSeconds']) {
        const n = value[key];
        if (n !== undefined && !(Number.isFinite(n) && n >= 0)) {
            throw invalid(`nativeFallback.${key}`, 'a number of seconds, 0 or more', n);
        }
    }
    const batch = value.batchSize;
    if (batch !== undefined && !(Number.isInteger(batch) && batch >= 1)) {
        throw invalid('nativeFallback.batchSize', 'an integer, 1 or more', batch);
    }
    if (value.track !== undefined &&
        !(typeof TextTrack === 'function' && value.track instanceof TextTrack)) {
        throw invalid('nativeFallback.track', 'a TextTrack', value.track);
    }
}
// a scheme, or a path starting with / ./ or ../
export const URL_LIKE = /^(\.{0,2}\/|[a-z][a-z0-9+.-]*:)/i;
/** Throws `invalid-argument` when `wasmKernels` is not a module URL with the kernel bytes. */
export function checkWasmKernels(source) {
    if (source === undefined)
        return;
    const { module, bytes } = source;
    // a package name would resolve to a path on the page, so only URLs and paths are accepted
    if (!(module instanceof URL) && !(typeof module === 'string' && URL_LIKE.test(module))) {
        throw invalid('wasmKernels.module', 'a URL, not a package name', String(module));
    }
    if (typeof bytes?.abiVersion !== 'number' ||
        !(bytes.simd instanceof Uint8Array) ||
        !(bytes.scalar instanceof Uint8Array)) {
        throw invalid('wasmKernels.bytes', '{ abiVersion, simd, scalar } with Uint8Array modules', bytes);
    }
}
/** The kernels in the shape of the worker's init message. */
export function workerKernels(source) {
    return { module: absoluteUrl(source.module), bytes: source.bytes };
}
/** Throws `invalid-argument` (or `not-supported`) for the first bad value. */
export function checkEngineSettings(s) {
    if (s.timeOffset !== undefined && !Number.isFinite(s.timeOffset)) {
        throw invalid('timeOffset', 'a number of milliseconds', s.timeOffset);
    }
    checkRendererSettings(s);
    if (s.useBlackBars !== undefined)
        checkBoolean('useBlackBars', s.useBlackBars);
    if (s.cacheLimits !== undefined)
        resolveCacheLimits(s.cacheLimits, defaultOutlineMax());
    if (s.colorMatrix != null && !COLOR_SPACE.test(s.colorMatrix)) {
        throw invalid('colorMatrix', "a color space like 'BT.709 TV', or null", s.colorMatrix);
    }
    if (s.defaultFamily != null && typeof s.defaultFamily !== 'string') {
        throw invalid('defaultFamily', 'a font family name, or null', s.defaultFamily);
    }
    if (s.fallbackFamilies !== undefined)
        parseFallbackEntries(s.fallbackFamilies);
    if (s.userStyle !== undefined)
        checkUserStyle(s.userStyle);
}
/** The part of the settings the worker needs, in the shape of its update message. */
export function workerUpdate(s) {
    const renderer = {};
    for (const key of [
        'fontScale',
        'margins',
        'useMargins',
        'linePosition',
        'pixelAspect',
        'features',
        'styleOverride',
        'cacheLimits',
    ]) {
        if (s[key] !== undefined)
            renderer[key] = s[key];
    }
    if ('language' in s)
        renderer['language'] = s.language;
    const fonts = {
        ...(s.defaultFamily !== undefined && { defaultFamily: s.defaultFamily }),
        ...(s.fallbackFamilies !== undefined && { fallbackFamilies: s.fallbackFamilies }),
    };
    return {
        ...(Object.keys(renderer).length > 0 && { renderer: renderer }),
        ...(Object.keys(fonts).length > 0 && { fonts }),
        ...(s.colorMatrix !== undefined && { colorMatrix: s.colorMatrix }),
    };
}
/** An absolute URL, resolved against the page, since the worker resolves against itself. */
export function absoluteUrl(url) {
    return new URL(url, document.baseURI).href;
}
