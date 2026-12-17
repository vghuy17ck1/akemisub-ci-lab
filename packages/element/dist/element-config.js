/** Attributes, each with the key it sets. */
export const ATTRIBUTES = {
    src: 'src',
    type: 'type',
    language: 'language',
    backend: 'backend',
    'worker-url': 'workerUrl',
    'time-offset': 'timeOffset',
    'font-scale': 'fontScale',
    'default-family': 'defaultFamily',
    fonts: 'fonts',
    catalog: 'catalog',
    'local-fonts': 'localFonts',
    'native-fallback': 'nativeFallback',
    'max-render-height': 'maxRenderHeight',
    'target-fps': 'targetFps',
    'raster-workers': 'rasterWorkers',
    'user-style': 'userStyle',
    'use-black-bars': 'useBlackBars',
    'bottom-inset': 'bottomInset',
};
// Changing these loads a track again. Everything else that is not a setting starts a new engine.
export const TRACK_KEYS = ['src', 'type', 'track'];
function booleanOf(text) {
    return text !== null && text !== 'false';
}
/** `native-fallback="false"` turns the fallback off, as the property does. */
function nativeFallbackOf(text) {
    return text !== 'false';
}
function listOf(text) {
    return text.split(/[\s,]+/).filter((part) => part !== '');
}
/** The value an attribute gives, or undefined when it is removed. Bad text becomes a bad value, which the engine reports. */
export function valueOfAttribute(key, text) {
    if (text === null)
        return undefined;
    switch (key) {
        case 'timeOffset':
        case 'fontScale':
        case 'maxRenderHeight':
        case 'targetFps':
        case 'bottomInset':
            return text.trim() === '' ? Number.NaN : Number(text);
        case 'rasterWorkers':
            return text === 'auto' ? 'auto' : text.trim() === '' ? Number.NaN : Number(text);
        case 'localFonts':
        case 'useBlackBars':
            return booleanOf(text);
        case 'nativeFallback':
            return nativeFallbackOf(text);
        case 'fonts':
            return listOf(text);
        case 'userStyle':
            try {
                return JSON.parse(text);
            }
            catch {
                return text;
            }
        default:
            return text;
    }
}
/** The engine options of a configuration: the `options` object, then the named keys over it. */
export function engineOptionsOf(config) {
    const out = { ...config.options };
    const named = {
        backend: config.backend,
        workerUrl: config.workerUrl,
        timeOffset: config.timeOffset,
        fontScale: config.fontScale,
        language: config.language,
        defaultFamily: config.defaultFamily,
        localFonts: config.localFonts,
        nativeFallback: config.nativeFallback,
        maxRenderHeight: config.maxRenderHeight,
        targetFps: config.targetFps,
        rasterWorkers: config.rasterWorkers,
        userStyle: config.userStyle,
        useBlackBars: config.useBlackBars,
        bottomInset: config.bottomInset,
    };
    for (const [name, value] of Object.entries(named))
        if (value !== undefined)
            out[name] = value;
    const fonts = {
        ...(config.options?.fonts ?? {}),
        ...(config.fonts !== undefined && { fonts: config.fonts }),
        ...(config.lazyFonts !== undefined && { lazyFonts: config.lazyFonts }),
        ...(config.catalog !== undefined && { catalog: config.catalog }),
    };
    if (Object.keys(fonts).length > 0)
        out['fonts'] = fonts;
    return out;
}
