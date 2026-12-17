import type { Shaper } from '@akemisub/text';
/** The shaper of a module that exports `createHarfBuzzShaper`, like @akemisub/shaper-harfbuzz. */
export declare function loadAppShaper(module: string, options: object | undefined): Promise<Shaper>;
