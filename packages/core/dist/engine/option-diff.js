// Tells which engine options changed between two configurations, so a host can send the settings
// to `setOptions` and start a new engine only for the rest.
/** Options that `setOptions` takes. Changing any other option needs a new engine. */
export const ENGINE_SETTING_KEYS = [
    'timeOffset',
    'fontScale',
    'margins',
    'useMargins',
    'linePosition',
    'bottomInset',
    'pixelAspect',
    'features',
    'styleOverride',
    'cacheLimits',
    'language',
    'colorMatrix',
    'defaultFamily',
    'fallbackFamilies',
    'userStyle',
    'useBlackBars',
];
function isPlain(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}
/**
 * True when two values hold the same data: plain objects and arrays by content, URLs by address,
 * and everything else (functions, buffers, tracks) by reference. A new literal with the same
 * content is the same value, so an app can pass one on every render.
 */
export function sameValue(a, b) {
    if (Object.is(a, b))
        return true;
    if (Array.isArray(a)) {
        return Array.isArray(b) && a.length === b.length && a.every((item, i) => sameValue(item, b[i]));
    }
    if (isPlain(a) && isPlain(b)) {
        const keys = Object.keys(a);
        return (keys.length === Object.keys(b).length &&
            keys.every((key) => key in b && sameValue(a[key], b[key])));
    }
    return a instanceof URL && b instanceof URL && a.href === b.href;
}
/** The names of the keys that differ between two option objects. */
export function changedOptionKeys(before, after) {
    const a = before ?? {};
    const b = after ?? {};
    const names = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...names].filter((name) => !sameValue(a[name], b[name]));
}
/** Only the settings of an options object. */
export function pickSettings(source) {
    const out = {};
    for (const key of ENGINE_SETTING_KEYS) {
        if (key in source)
            out[key] = source[key];
    }
    return out;
}
