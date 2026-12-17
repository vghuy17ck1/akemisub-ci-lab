// The AAT layout code is loaded on first use, so a bundler splits it into one chunk at the
// import() below. Plan and shape code reach it only through `aat()`; type imports are fine.
import { ShaperNotLoadedError } from '../../errors.js';
let code;
/** The loaded AAT code. */
export function aat() {
    if (!code)
        throw new ShaperNotLoadedError('aat');
    return code;
}
/** Loads the AAT code: morx, kerx, kern and trak. */
export async function loadAat() {
    if (code)
        return;
    code = (await import('./code.js')).AAT_CODE;
}
