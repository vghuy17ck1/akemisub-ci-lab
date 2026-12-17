// libass ass_parse.c ass_process_karaoke_effects: the karaoke fill border of each word, as an
// x offset from each glyph. Runs after wrapping and before reordering.
import { lrint } from '@akemisub/text';
import { EF_KARAOKE_KF, EF_NONE } from '../ass/tags/state.js';
/** @frameLoop */
export function processKaraoke(a, timeInEvent) {
    const n = a.length;
    let timing = 0;
    let skipTiming = 0;
    let effectType = EF_NONE;
    let lastBoundary = -1;
    let hasReset = false;
    for (let i = 0; i <= n; i++) {
        if (i < n && !a.startsNewRun[i]) {
            if (a.resetEffect[i]) {
                hasReset = true;
                skipTiming = 0;
            }
            // \k12345\k0 without a run break keeps one word but delays the next.
            skipTiming = (skipTiming + (a.effectSkipTiming[i] >>> 0)) | 0;
            continue;
        }
        const start = lastBoundary;
        const end = i;
        lastBoundary = end;
        if (start < 0)
            continue;
        if (a.effectType[start] !== EF_NONE)
            effectType = a.effectType[start];
        if (effectType === EF_NONE)
            continue;
        if (a.resetEffect[start])
            timing = 0;
        const tmStart = timing + a.effectSkipTiming[start];
        let tmEnd = tmStart + a.effectTiming[start];
        timing = ((hasReset ? 0 : tmEnd) + skipTiming) | 0;
        skipTiming = 0;
        hasReset = false;
        if (effectType !== EF_KARAOKE_KF)
            tmEnd = tmStart;
        let x;
        if (timeInEvent < tmStart) {
            x = -100000000;
        }
        else if (timeInEvent >= tmEnd) {
            x = 100000000;
        }
        else {
            let first = start;
            let last = end - 1;
            while (first < last && a.skip[first])
                first++;
            while (first < last && a.skip[last])
                last--;
            const xStart = a.posX[first];
            const xEnd = a.posX[last] + a.advanceX[last];
            let dt = (timeInEvent - tmStart) / (tmEnd - tmStart);
            const frz = a.frz[start] % 360;
            if (frz > 90 && frz < 270) {
                // Fill from right to left.
                dt = 1 - dt;
                for (let k = start; k < end; k++) {
                    const c = a.c0[k];
                    a.c0[k] = a.c1[k];
                    a.c1[k] = c;
                }
            }
            x = xStart + lrint((xEnd - xStart) * dt);
        }
        for (let k = start; k < end; k++) {
            a.effectType[k] = effectType;
            a.effectTiming[k] = x - a.posX[k];
        }
    }
}
