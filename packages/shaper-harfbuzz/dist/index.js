import { HarfBuzz } from './harfbuzz.js';
import { HarfBuzzShaper } from './shaper.js';
/** Loads HarfBuzz and returns a shaper for `engine.setShaper()`. */
export async function createHarfBuzzShaper(options = {}) {
    const wasm = options.wasm ?? new URL('./harfbuzz.wasm', import.meta.url);
    return new HarfBuzzShaper(await HarfBuzz.load(wasm));
}
