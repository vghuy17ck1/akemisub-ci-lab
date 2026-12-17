import type { Shaper } from '@akemisub/text';
import { type WasmSource } from './harfbuzz.js';
export type { WasmSource } from './harfbuzz.js';
export interface HarfBuzzShaperOptions {
    /** harfbuzz.wasm as a URL, bytes or compiled module. Defaults to the copy beside this module. */
    readonly wasm?: WasmSource;
}
/** Loads HarfBuzz and returns a shaper for `engine.setShaper()`. */
export declare function createHarfBuzzShaper(options?: HarfBuzzShaperOptions): Promise<Shaper>;
