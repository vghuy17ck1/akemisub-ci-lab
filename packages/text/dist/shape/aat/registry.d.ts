import type { ShapeFont } from '../font.js';
import type { applyKern } from './kern.js';
import type { applyKerx } from './kerx.js';
import type { compileAatMap } from './map.js';
import type { MorxApplier } from './morx.js';
import type { applyTrak } from './trak.js';
export interface AatCode {
    applyKern: typeof applyKern;
    applyKerx: typeof applyKerx;
    applyTrak: typeof applyTrak;
    compileAatMap: typeof compileAatMap;
    createMorx(font: ShapeFont): MorxApplier;
}
/** The loaded AAT code. */
export declare function aat(): AatCode;
/** Loads the AAT code: morx, kerx, kern and trak. */
export declare function loadAat(): Promise<void>;
