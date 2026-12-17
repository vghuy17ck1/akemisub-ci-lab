/** Options that `setOptions` takes. Changing any other option needs a new engine. */
export declare const ENGINE_SETTING_KEYS: readonly ["timeOffset", "fontScale", "margins", "useMargins", "linePosition", "bottomInset", "pixelAspect", "features", "styleOverride", "cacheLimits", "language", "colorMatrix", "defaultFamily", "fallbackFamilies", "userStyle", "useBlackBars"];
/**
 * True when two values hold the same data: plain objects and arrays by content, URLs by address,
 * and everything else (functions, buffers, tracks) by reference. A new literal with the same
 * content is the same value, so an app can pass one on every render.
 */
export declare function sameValue(a: unknown, b: unknown): boolean;
/** The names of the keys that differ between two option objects. */
export declare function changedOptionKeys(before: Readonly<Record<string, unknown>> | undefined, after: Readonly<Record<string, unknown>> | undefined): string[];
/** Only the settings of an options object. */
export declare function pickSettings(source: object): Record<string, unknown>;
