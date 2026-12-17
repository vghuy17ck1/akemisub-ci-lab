// Loads the shaping code a run needs, so shape() can stay synchronous.
import { loadAat } from './aat/registry.js';
import { loadShaper } from './complex/loader.js';
import { planShaperKind } from './plan.js';
const AAT_TABLES = ['morx', 'mort', 'kerx', 'kern', 'trak', 'feat'];
/**
 * Loads the script shaper and the AAT code that shaping a run in this font would use. Await it
 * before shape(); it is cheap once the code is loaded.
 */
export async function prepareShaping(font, script, direction, language = '', _features = []) {
    const loads = [loadShaper(planShaperKind(font, direction, script, language))];
    if (AAT_TABLES.some((t) => font.face.hasTable(t)))
        loads.push(loadAat());
    await Promise.all(loads);
}
