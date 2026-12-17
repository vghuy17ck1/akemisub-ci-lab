// The AAT chunk: everything the registry loads together.
import { applyKern } from './kern.js';
import { applyKerx } from './kerx.js';
import { compileAatMap } from './map.js';
import { MorxApplier, MorxTable } from './morx.js';
import { applyTrak } from './trak.js';
export const AAT_CODE = {
    applyKern,
    applyKerx,
    applyTrak,
    compileAatMap,
    createMorx: (font) => new MorxApplier(font, new MorxTable(font)),
};
