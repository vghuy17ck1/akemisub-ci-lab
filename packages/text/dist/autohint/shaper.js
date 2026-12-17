// Cluster shaper matching FreeType's af_shaper_get_cluster_hb (src/autofit/afshaper.c)
// and skrifa/src/outline/autohint/shape.rs, falling back cleanly when complex shapers
// are not preloaded so lazy chunk loading stays intact.
import { ShaperNotLoadedError } from '../errors.js';
import { Buffer, DIRECTION_INVALID, DIRECTION_LTR, DIRECTION_RTL, isBackward, isDefaultIgnorableInfo, } from '../shape/buffer.js';
import { ShapeFont } from '../shape/font.js';
import { positionFinishOffsets, positionStart } from '../shape/gpos.js';
import { otTags } from '../shape/language.js';
import { substituteStart, TableApplier } from '../shape/lookup.js';
import { F_GLOBAL, F_GLOBAL_MANUAL_JOINERS, F_NONE, GPOS, GSUB, OtMapBuilder, } from '../shape/map.js';
import { FEATURE_GLOBAL_END } from '../shape/plan.js';
import { scriptDirection, shaperKind } from '../shape/script.js';
import { shape } from '../shape/shape.js';
import { tag } from '../tag.js';
import { scriptOf } from '../unicode/unicode.js';
const EMPTY_FEATURES = [];
const EMPTY_LANGS = [];
const TAG_ZYYY = tag('Zyyy');
const TAG_ZINH = tag('Zinh');
const TAG_ZZZZ = tag('Zzzz');
const TAG_RVRN = tag('rvrn');
const TAG_LTRA = tag('ltra');
const TAG_LTRM = tag('ltrm');
const TAG_RTLA = tag('rtla');
const TAG_CSWH = tag('cswh');
const TAG_MSET = tag('mset');
const TAG_MEDI = tag('medi');
const TAG_ISOL = tag('isol');
const COMMON_FEATURES = [
    [tag('abvm'), F_GLOBAL],
    [tag('blwm'), F_GLOBAL],
    [tag('ccmp'), F_GLOBAL],
    [tag('locl'), F_GLOBAL],
    [tag('mark'), F_GLOBAL_MANUAL_JOINERS],
    [tag('mkmk'), F_GLOBAL_MANUAL_JOINERS],
    [tag('rlig'), F_GLOBAL],
];
const HORIZONTAL_FEATURES = [
    tag('calt'),
    tag('clig'),
    tag('curs'),
    tag('dist'),
    tag('kern'),
    tag('liga'),
    tag('rclt'),
];
const INDIC_FEATURES = [
    tag('nukt'),
    tag('akhn'),
    tag('rphf'),
    tag('pref'),
    tag('blwf'),
    tag('abvf'),
    tag('half'),
    tag('pstf'),
    tag('vatu'),
    tag('cjct'),
    tag('cfar'),
    tag('pres'),
    tag('abvs'),
    tag('blws'),
    tag('psts'),
    tag('haln'),
];
export class ClusterShaper {
    font;
    buf = new Buffer(16);
    refBuf = new Buffer(16);
    gsubApplier;
    gposApplier;
    spaceGlyph;
    glyphs = new Uint32Array(16);
    advances = new Int32Array(16);
    yOffsets = new Int32Array(16);
    length = 0;
    constructor(face) {
        this.font = new ShapeFont(face);
        this.spaceGlyph = this.font.funcs.nominalGlyph(0x20);
    }
    shapeCluster(codepoints, featureTag) {
        this.fillBuffer(this.buf, codepoints);
        this.runShape(this.buf, featureTag);
        if (featureTag !== 0) {
            this.fillBuffer(this.refBuf, codepoints);
            this.runShape(this.refBuf, 0);
            const count = this.buf.len;
            if (count === this.refBuf.len) {
                let same = true;
                for (let i = 0; i < count; i++) {
                    if (this.buf.glyph[i] !== this.refBuf.glyph[i]) {
                        same = false;
                        break;
                    }
                }
                // Feature made no change to glyph indices: treat as absent (afshaper.c:557).
                if (same) {
                    this.length = 0;
                    return 0;
                }
            }
        }
        const len = this.buf.len;
        if (len > this.glyphs.length) {
            this.glyphs = new Uint32Array(len);
            this.advances = new Int32Array(len);
            this.yOffsets = new Int32Array(len);
        }
        for (let i = 0; i < len; i++) {
            this.glyphs[i] = this.buf.glyph[i];
            this.advances[i] = this.buf.xAdvance[i];
            this.yOffsets[i] = this.buf.yOffset[i];
        }
        this.length = len;
        return len;
    }
    fillBuffer(b, codepoints) {
        b.reset();
        let script = 0;
        for (let i = 0; i < codepoints.length; i++) {
            const cp = codepoints[i];
            b.add(cp, i);
            if (script === 0) {
                const s = scriptOf(cp);
                if (s !== TAG_ZYYY && s !== TAG_ZINH && s !== TAG_ZZZZ)
                    script = s;
            }
        }
        if (script === 0 && codepoints.length > 0)
            script = TAG_ZYYY;
        b.script = script;
        const dir = scriptDirection(script);
        b.direction = dir === DIRECTION_INVALID ? DIRECTION_LTR : dir;
    }
    runShape(b, featureTag) {
        const features = featureTag === 0
            ? EMPTY_FEATURES
            : [{ tag: featureTag, value: 1, start: 0, end: FEATURE_GLOBAL_END }];
        try {
            shape(this.font, b, features);
        }
        catch (e) {
            if (!(e instanceof ShaperNotLoadedError))
                throw e;
            this.shapeFallback(b, featureTag);
        }
    }
    // Synchronous GSUB/GPOS fallback when script-specific shapers have not been preloaded.
    shapeFallback(b, featureTag) {
        if (b.len === 0)
            return;
        const tags = otTags(b.script, '');
        const builder = new OtMapBuilder(this.font.gsub, this.font.gpos, tags.scripts, EMPTY_LANGS);
        builder.enableFeature(TAG_RVRN, F_NONE, 1);
        builder.addGsubPause();
        if (b.direction === DIRECTION_LTR) {
            builder.enableFeature(TAG_LTRA, F_NONE, 1);
            builder.enableFeature(TAG_LTRM, F_NONE, 1);
        }
        else if (b.direction === DIRECTION_RTL) {
            builder.enableFeature(TAG_RTLA, F_NONE, 1);
        }
        const kind = shaperKind(b.script, true, builder.chosenScript[GSUB]);
        if (kind === 'arabic') {
            builder.enableFeature(TAG_CSWH, F_GLOBAL, 1);
            builder.enableFeature(TAG_MSET, F_GLOBAL, 1);
            if (b.len === 3 && b.glyph[0] === 0x200d && b.glyph[2] === 0x200d) {
                builder.enableFeature(TAG_MEDI, F_GLOBAL, 1);
            }
            else if (b.len === 1) {
                builder.enableFeature(TAG_ISOL, F_GLOBAL, 1);
            }
        }
        else if (kind === 'indic' || kind === 'khmer' || kind === 'myanmar' || kind === 'use') {
            for (let i = 0; i < INDIC_FEATURES.length; i++) {
                builder.enableFeature(INDIC_FEATURES[i], F_GLOBAL, 1);
            }
        }
        for (let i = 0; i < COMMON_FEATURES.length; i++) {
            const f = COMMON_FEATURES[i];
            builder.enableFeature(f[0], f[1], 1);
        }
        for (let i = 0; i < HORIZONTAL_FEATURES.length; i++) {
            builder.enableFeature(HORIZONTAL_FEATURES[i], F_GLOBAL, 1);
        }
        if (featureTag !== 0)
            builder.enableFeature(featureTag, F_GLOBAL, 1);
        builder.addGsubPause();
        builder.addGposPause();
        const map = builder.compile();
        const funcs = this.font.funcs;
        for (let i = 0; i < b.len; i++) {
            b.mask[i] = map.globalMask;
            b.initUnicodeProps(i);
            b.glyph[i] = funcs.nominalGlyph(b.glyph[i]);
        }
        substituteStart(this.font, b);
        if (this.font.gsub) {
            this.gsubApplier ??= this.makeApplier(GSUB, this.font.gsub, b);
            applyFallbackTable(GSUB, map, this.gsubApplier, b);
        }
        b.clearPositions();
        for (let i = 0; i < b.len; i++) {
            b.xAdvance[i] = funcs.hAdvance(b.glyph[i]);
        }
        if (this.font.gpos) {
            positionStart(b);
            this.gposApplier ??= this.makeApplier(GPOS, this.font.gpos, b);
            applyFallbackTable(GPOS, map, this.gposApplier, b);
            positionFinishOffsets(b);
        }
        if (isBackward(b.direction))
            b.reverse();
        for (let i = 0; i < b.len; i++) {
            if (isDefaultIgnorableInfo(b.var1[i], b.var2[i])) {
                b.glyph[i] = this.spaceGlyph;
                b.xAdvance[i] = 0;
                b.xOffset[i] = 0;
                b.yOffset[i] = 0;
            }
        }
    }
    makeApplier(table, header, b) {
        return new TableApplier(table, this.font, header, b);
    }
}
function applyFallbackTable(table, map, applier, b) {
    const stages = map.stages[table];
    const lookups = map.lookups[table];
    applier.ctx.reset(b);
    let i = 0;
    for (let s = 0; s < stages.length; s++) {
        const stage = stages[s];
        const ctx = applier.ctx;
        for (; i < stage.lastLookup; i++) {
            const entry = lookups[i];
            if (!entry)
                continue;
            const lookup = applier.lookups.get(entry.index);
            if (!lookup || lookup.disabled)
                continue;
            if (!lookup.digest.mayIntersect(b.digest))
                continue;
            ctx.lookupIndex = entry.index;
            ctx.setLookupMask(entry.mask);
            ctx.autoZwj = entry.autoZwj;
            ctx.autoZwnj = entry.autoZwnj;
            ctx.random = entry.random;
            ctx.perSyllable = entry.perSyllable;
            applier.applyString(lookup, entry.index);
        }
        i = stage.lastLookup;
    }
}
