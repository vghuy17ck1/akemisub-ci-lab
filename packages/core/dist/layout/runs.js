// Style runs, shape runs, BiDi levels and shaping: libass ass_render.c split_style_runs and
// ass_shaper.c ass_shaper_find_runs, ass_shaper_shape, shape_harfbuzz.
import { assFeatures, BC_B, DIRECTION_LTR, DIRECTION_RTL, determineScripts, isHarfbuzzIgnorable, isShapingControl, lrint, scriptLanguage, } from '@akemisub/text';
import { DECO_ROTATE, EF_NONE } from '../ass/tags/state.js';
/** @frameLoop */
export function splitStyleRuns(a) {
    const n = a.length;
    let lastEffectType = a.effectType[0];
    a.startsNewRun[0] = 1;
    for (let i = 1; i < n; i++) {
        const p = i - 1;
        const effectType = a.effectType[i];
        const newRun = a.effectTiming[i] !== 0 ||
            (effectType !== EF_NONE && effectType !== lastEffectType) ||
            a.drawingTextId[i] >= 0 ||
            a.drawingTextId[p] >= 0 ||
            a.fontFamilyId[p] !== a.fontFamilyId[i] ||
            a.fontVertical[p] !== a.fontVertical[i] ||
            a.fontSize[p] !== a.fontSize[i] ||
            a.c0[p] !== a.c0[i] ||
            a.c1[p] !== a.c1[i] ||
            a.c2[p] !== a.c2[i] ||
            a.c3[p] !== a.c3[i] ||
            a.be[p] !== a.be[i] ||
            a.blur[p] !== a.blur[i] ||
            a.shadowX[p] !== a.shadowX[i] ||
            a.shadowY[p] !== a.shadowY[i] ||
            a.frx[p] !== a.frx[i] ||
            a.fry[p] !== a.fry[i] ||
            a.frz[p] !== a.frz[i] ||
            a.fax[p] !== a.fax[i] ||
            a.fay[p] !== a.fay[i] ||
            a.scaleX[p] !== a.scaleX[i] ||
            a.scaleY[p] !== a.scaleY[i] ||
            a.borderStyle[p] !== a.borderStyle[i] ||
            a.borderX[p] !== a.borderX[i] ||
            a.borderY[p] !== a.borderY[i] ||
            a.hspacing[p] !== a.hspacing[i] ||
            a.italic[p] !== a.italic[i] ||
            a.bold[p] !== a.bold[i] ||
            ((a.flags[p] ^ a.flags[i]) & ~DECO_ROTATE) !== 0;
        a.startsNewRun[i] = newRun ? 1 : 0;
        if (effectType !== EF_NONE)
            lastEffectType = effectType;
    }
}
/** @frameLoop */
export function findShapeRuns(a) {
    const n = a.length;
    determineScripts(a.symbol, n, a.script);
    for (let i = 0; i < n; i++) {
        if (isHarfbuzzIgnorable(a.symbol[i]))
            a.skip[i] = 1;
    }
    let run = 0;
    for (let i = 0; i < n; i++) {
        if (a.drawingTextId[i] < 0 && !a.skip[i]) {
            const set = a.fontSets[i];
            if (set) {
                // frame-loop-ignore: a hit walks the charmaps; a miss adds a fallback face once
                a.glyphIndex[i] = set.glyphIndex(a.symbol[i]);
                a.faceIndex[i] = set.face;
            }
        }
        if (i > 0) {
            const p = i - 1;
            if (a.fontSets[p] !== a.fontSets[i] ||
                (!a.skip[i] && a.faceIndex[p] !== a.faceIndex[i]) ||
                a.script[p] !== a.script[i] ||
                a.startsNewRun[i] ||
                (!a.wholeText && a.hspacing[i] !== 0) ||
                a.flags[p] !== a.flags[i]) {
                run++;
            }
            else if (a.skip[i]) {
                a.faceIndex[i] = a.faceIndex[p];
            }
        }
        a.shapeRunId[i] = run;
    }
}
/**
 * Embedding levels one BiDi paragraph at a time, as ass_shaper_shape does.
 *
 * @frameLoop
 */
export function resolveBidiLevels(a, matchBrackets) {
    const n = a.length;
    const bidi = a.bidi;
    bidi.loadText(a.symbol, n);
    let lastBreak = 0;
    let paragraph = 0;
    for (let i = 0; i < n; i++) {
        if (i === n - 1 ||
            bidi.classes[i] === BC_B ||
            (!a.wholeText && (a.startsNewRun[i + 1] || a.hspacing[i] !== 0))) {
            // a lone drawing is one neutral character, level 0 under either base direction
            if (lastBreak === i && a.drawingTextId[i] >= 0) {
                a.bidiLevels[i] = 0;
                if (a.wholeText)
                    a.paragraphLevels[paragraph++] = 0;
                lastBreak = i + 1;
                continue;
            }
            const level = bidi.resolveRange(lastBreak, i + 1, a.baseDirection, matchBrackets);
            for (let k = lastBreak; k <= i; k++)
                a.bidiLevels[k] = bidi.levels[k];
            if (a.wholeText)
                a.paragraphLevels[paragraph++] = level;
            lastBreak = i + 1;
        }
    }
}
/**
 * Shapes every run. False when a run's face cannot be set up, which fails the event as in libass.
 *
 * @frameLoop
 */
export function shapeText(a, shapers, fonts, cache, language, kerning) {
    const n = a.length;
    for (let i = 0; i < n; i++)
        a.skip[i] = 1;
    const run = a.shapeRun;
    const out = a.runBuf;
    for (let i = 0; i < n; i++) {
        if (a.drawingTextId[i] >= 0) {
            a.skip[i] = 0;
            continue;
        }
        const offset = i;
        const runId = a.shapeRunId[offset];
        const level = a.bidiLevels[offset];
        while (i < n - 1 && a.shapeRunId[i + 1] === runId && a.bidiLevels[i + 1] === level)
            i++;
        const set = a.fontSets[offset];
        const font = set
            ? fonts.get(set, a.faceIndex[offset], a.fontSize[offset])
            : undefined;
        if (!font)
            return false;
        run.text = a.symbol;
        run.offset = offset;
        run.length = i - offset + 1;
        if (a.wholeText) {
            run.start = 0;
            run.end = n;
        }
        else {
            let lead = 0;
            let trail = 0;
            if (offset > 0 && !a.startsNewRun[offset] && isShapingControl(a.symbol[offset - 1]))
                lead = 1;
            if (i < n - 1 && !a.startsNewRun[i + 1] && isShapingControl(a.symbol[i + 1]))
                trail = 1;
            run.start = offset - lead;
            run.end = i + 1 + trail;
        }
        const script = a.script[offset];
        run.font = font.font;
        run.script = script;
        run.direction = level & 1 ? DIRECTION_RTL : DIRECTION_LTR;
        run.language = language || scriptLanguage(script);
        const vertical = a.fontVertical[offset] !== 0;
        const spaced = a.hspacing[offset] !== 0;
        run.features = assFeatures(vertical, spaced, kerning);
        // the three flags that pick the feature set
        const features = (vertical ? 4 : 0) + (spaced ? 2 : 0) + (kerning ? 1 : 0);
        if (!cache.lookup(run, font.id, features, shapers.version, out)) {
            // frame-loop-ignore: the shaper's own allocation profile is covered by its package
            shapers.shaperFor(script).shape(run, out);
            cache.store(run, font.id, features, out);
        }
        addShapedGlyphs(a, out.len);
    }
    return true;
}
// shape_harfbuzz_process_run. Clusters are indices into the event text.
/** @frameLoop */
function addShapedGlyphs(a, count) {
    const out = a.runBuf;
    for (let j = 0; j < count; j++) {
        const root = out.cluster[j];
        let g = root;
        if (!a.skip[g]) {
            while (a.next[g] >= 0)
                g = a.next[g];
            const added = a.addClusterGlyph();
            a.copyGlyph(added, g);
            a.next[g] = added;
            g = added;
        }
        a.skip[g] = 0;
        a.glyphIndex[g] = out.glyph[j];
        const sx = a.scaleX[g];
        const sy = a.scaleY[g];
        a.offsetX[g] = lrint(out.xOffset[j] * sx);
        a.offsetY[g] = lrint(-out.yOffset[j] * sy);
        a.advanceX[g] = lrint(out.xAdvance[j] * sx);
        a.advanceY[g] = lrint(-out.yAdvance[j] * sy);
        a.clusterAdvanceX[root] = a.clusterAdvanceX[root] + a.advanceX[g];
        a.clusterAdvanceY[root] = a.clusterAdvanceY[root] + a.advanceY[g];
    }
}
