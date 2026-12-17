import { AkemiSubError } from '../errors/akemisub-error.js';
/** The shaper of a module that exports `createHarfBuzzShaper`, like @akemisub/shaper-harfbuzz. */
export async function loadAppShaper(module, options) {
    if (!URL.canParse(module)) {
        throw new AkemiSubError('invalid-argument', `shaper module must be an absolute URL: ${module}`);
    }
    const loaded = (await import(/* @vite-ignore */ module));
    if (typeof loaded.createHarfBuzzShaper !== 'function') {
        throw new AkemiSubError('invalid-argument', `${module} has no createHarfBuzzShaper export`);
    }
    return loaded.createHarfBuzzShaper(options);
}
