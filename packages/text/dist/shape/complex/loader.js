export const loadedShapers = new Map();
/** Kinds that have a ported shaper besides the default one. */
export const PORTED_SHAPERS = [
    'arabic',
    'hangul',
    'hebrew',
    'indic',
    'khmer',
    'myanmar',
    'myanmar-zawgyi',
    'thai',
    'use',
];
async function importShaper(kind) {
    switch (kind) {
        case 'arabic':
            return (await import('./arabic.js')).ARABIC_SHAPER;
        case 'hangul':
            return (await import('./hangul.js')).HANGUL_SHAPER;
        case 'hebrew':
            return (await import('./hebrew.js')).HEBREW_SHAPER;
        case 'indic':
            return (await import('./indic.js')).INDIC_SHAPER;
        case 'khmer':
            return (await import('./khmer.js')).KHMER_SHAPER;
        case 'myanmar':
            return (await import('./myanmar.js')).MYANMAR_SHAPER;
        case 'myanmar-zawgyi':
            return (await import('./myanmar.js')).MYANMAR_ZAWGYI_SHAPER;
        case 'thai':
            return (await import('./thai.js')).THAI_SHAPER;
        case 'use':
            return (await import('./use.js')).USE_SHAPER;
        default:
            return undefined;
    }
}
/** Loads the shaper for a kind. Kinds without a ported shaper need nothing. */
export async function loadShaper(kind) {
    if (loadedShapers.has(kind))
        return;
    const shaper = await importShaper(kind);
    if (shaper)
        loadedShapers.set(kind, shaper);
}
