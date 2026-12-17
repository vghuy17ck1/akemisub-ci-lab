import { tag } from '../tag.js';
import { GC_DECIMAL_NUMBER, GC_LOWERCASE_LETTER, GC_MODIFIER_LETTER, GC_MODIFIER_SYMBOL, GC_NON_SPACING_MARK, GC_OTHER_LETTER, GC_SPACE_SEPARATOR, GC_TITLECASE_LETTER, GC_UPPERCASE_LETTER, isExtendedPictographic, mirroring, verticalForm, } from '../unicode/unicode.js';
import { aat } from './aat/registry.js';
import { ApplyContext } from './apply.js';
import { BUFFER_BOT, BUFFER_DO_NOT_INSERT_DOTTED_CIRCLE, BUFFER_PRESERVE_DEFAULT_IGNORABLES, BUFFER_PRODUCE_SAFE_TO_INSERT_TATWEEL, BUFFER_PRODUCE_UNSAFE_TO_CONCAT, BUFFER_REMOVE_DEFAULT_IGNORABLES, DIRECTION_INVALID, DIRECTION_LTR, DIRECTION_RTL, DIRECTION_TTB, GLYPH_FLAG_DEFINED, GLYPH_FLAG_SAFE_TO_INSERT_TATWEEL, GLYPH_FLAG_UNSAFE_TO_BREAK, GLYPH_FLAG_UNSAFE_TO_CONCAT, GPROPS_BASE, GPROPS_MARK, isBackward, isDefaultIgnorableInfo, isForward, isHorizontal, isUnicodeMark, isVariationSelectorInfo, isVertical, isZwj, reverseDirection, SCRATCH_AAT_HAS_DELETED, SCRATCH_HAS_CONTINUATIONS, SCRATCH_HAS_DEFAULT_IGNORABLES, SCRATCH_HAS_FRACTION_SLASH, SCRATCH_HAS_SPACE_FALLBACK, SCRATCH_HAS_VARIATION_SELECTOR_FALLBACK, UPROPS_CONTINUATION, UPROPS_GC, UPROPS_IGNORABLE, } from './buffer.js';
import { ZERO_WIDTH_MARKS_BY_GDEF_EARLY, ZERO_WIDTH_MARKS_BY_GDEF_LATE } from './complex/shaper.js';
import { fallbackSpaces, positionMarks, recategorizeMarks } from './fallback.js';
import { positionFinishOffsets, positionStart } from './gpos.js';
import { normalizeLanguage } from './language.js';
import { applyLayoutTable, substituteStart, TableApplier } from './lookup.js';
import { GPOS, GSUB } from './map.js';
import { normalize } from './normalize.js';
import { isGlobalFeature, ShapePlan } from './plan.js';
import { scriptDirection } from './script.js';
const NO_FEATURES = [];
const TAG_KERN_TABLE = tag('kern');
function emptyHeader(view) {
    return { view, offset: 0, scriptList: 0, featureList: 0, lookupList: 0, featureVariations: 0 };
}
const MAX_PLANS = 16;
/** Shaping state kept per font: lookup caches, apply contexts and plans. */
class FontState {
    gsub;
    gpos;
    /** GPOS-style context for kern table kerning. */
    kernCtx;
    kernOffset;
    plans = [];
    origin = new Int32Array(2);
    morxApplier;
    constructor(font, buffer) {
        this.gsub = font.gsub ? new TableApplier(GSUB, font, font.gsub, buffer) : undefined;
        this.gpos = font.gpos ? new TableApplier(GPOS, font, font.gpos, buffer) : undefined;
        this.kernCtx =
            this.gpos?.ctx ??
                new ApplyContext(GPOS, font.view, emptyHeader(font.view), font.gdef, font, buffer);
        this.kernOffset = font.face.tableOffset(TAG_KERN_TABLE);
    }
    morx(font) {
        this.morxApplier ??= aat().createMorx(font);
        return this.morxApplier;
    }
    plan(font, direction, script, language, features) {
        const plans = this.plans;
        for (let i = 0; i < plans.length; i++) {
            const p = plans[i];
            if (p.matches(direction, script, language, features))
                return p;
        }
        const plan = new ShapePlan(font, direction, script, language, features);
        if (plans.length >= MAX_PLANS)
            plans.shift();
        plans.push(plan);
        return plan;
    }
}
const states = new WeakMap();
/**
 * Shapes the buffer's text in place: code points become glyph ids with positions. The buffer's
 * direction must be set; its script picks the font's script table.
 */
export function shape(font, buffer, features = NO_FEATURES) {
    if (buffer.direction === DIRECTION_INVALID)
        throw new TypeError('shape: direction is not set');
    let state = states.get(font);
    if (!state) {
        state = new FontState(font, buffer);
        states.set(font, state);
    }
    const plan = state.plan(font, buffer.direction, buffer.script, buffer.language, features);
    buffer.enter();
    if (buffer.len > 0)
        shapeInternal(state, plan, font, buffer, features);
    buffer.leave();
}
function shapeInternal(state, plan, font, b, features) {
    const targetDirection = b.direction;
    setUnicodeProps(b, plan.map.globalMask);
    insertDottedCircle(font, b);
    formClusters(b);
    ensureNativeDirection(b);
    plan.complex.preprocessText?.(plan, font, b);
    // Substitute.
    rotateChars(plan, font, b, targetDirection);
    normalize(plan, font, b);
    setupMasks(plan, font, b, features);
    if (plan.fallbackMarkPositioning)
        recategorizeMarks(b);
    // The normalizer left each character's glyph in var1.
    for (let i = 0; i < b.len; i++)
        b.glyph[i] = b.var1[i];
    substituteStart(font, b);
    if (plan.fallbackGlyphClasses)
        synthesizeGlyphClasses(b);
    if (plan.applyMorx) {
        const map = features.length === 0
            ? plan.aatMap
            : aat().compileAatMap(font, normalizeLanguage(plan.language), features);
        state.morx(font).apply(b, map);
        if (plan.applyGpos) {
            b.updateDigest();
            removeAatDeleted(b);
        }
    }
    else {
        applyLayoutTable(plan, font, GSUB, state.gsub, b);
    }
    // Position.
    b.clearPositions();
    positionDefault(state, font, b);
    positionPlan(state, plan, font, b);
    if (isBackward(b.direction))
        b.reverse();
    if (plan.applyMorx && !plan.applyGpos)
        removeAatDeleted(b);
    dealWithVariationSelectors(b);
    hideDefaultIgnorables(font, b);
    plan.complex.postprocessGlyphs?.(plan, font, b);
    propagateFlags(b);
    b.direction = targetDirection;
}
function removeAatDeleted(b) {
    if (b.scratchFlags & SCRATCH_AAT_HAS_DELETED)
        b.deleteAatDeleted();
}
function setUnicodeProps(b, globalMask) {
    const len = b.len;
    for (let i = 0; i < len; i++) {
        const u = b.glyph[i];
        b.mask[i] = globalMask;
        b.initUnicodeProps(i);
        if (u < 0x80)
            continue;
        const v2 = b.var2[i];
        const gc = v2 & UPROPS_GC;
        if (gc === GC_LOWERCASE_LETTER ||
            gc === GC_UPPERCASE_LETTER ||
            gc === GC_TITLECASE_LETTER ||
            gc === GC_OTHER_LETTER ||
            gc === GC_SPACE_SEPARATOR)
            continue;
        // Marks are already continuations. The rest is a reduced form of grapheme clustering.
        if (gc === GC_MODIFIER_SYMBOL && u >= 0x1f3fb && u <= 0x1f3ff) {
            // Emoji skin tone modifiers.
            b.setContinuation(i);
        }
        else if (i !== 0 && u >= 0x1f1e6 && u <= 0x1f1ff) {
            // Regional indicators pair up.
            const prev = b.glyph[i - 1];
            if (prev >= 0x1f1e6 &&
                prev <= 0x1f1ff &&
                (b.var2[i - 1] & UPROPS_CONTINUATION) === 0)
                b.setContinuation(i);
        }
        else if (isZwj(v2)) {
            b.setContinuation(i);
            if (i + 1 < len && isExtendedPictographic(b.glyph[i + 1])) {
                i++;
                b.mask[i] = globalMask;
                b.initUnicodeProps(i);
                b.setContinuation(i);
            }
        }
        else if ((u >= 0xff9e && u <= 0xff9f) || (u >= 0xe0020 && u <= 0xe007f)) {
            // Halfwidth voicing marks and emoji tag characters.
            b.setContinuation(i);
        }
        else if (u === 0x2044) {
            b.scratchFlags |= SCRATCH_HAS_FRACTION_SLASH;
        }
    }
}
function insertDottedCircle(font, b) {
    if (b.flags & BUFFER_DO_NOT_INSERT_DOTTED_CIRCLE)
        return;
    if ((b.flags & BUFFER_BOT) === 0 || b.preContextLength !== 0)
        return;
    if (!isUnicodeMark(b.var2[0]))
        return;
    if (font.funcs.nominalGlyph(0x25cc) === 0)
        return;
    b.clearOutput();
    b.outputInfo(0x25cc, b.mask[0], b.cluster[0]);
    b.initOutUnicodeProps(0);
    b.sync();
}
function formClusters(b) {
    if ((b.scratchFlags & SCRATCH_HAS_CONTINUATIONS) === 0)
        return;
    const len = b.len;
    let start = 0;
    for (let i = 1; i <= len; i++) {
        if (i < len && b.var2[i] & UPROPS_CONTINUATION)
            continue;
        b.mergeGraphemeClusters(start, i);
        start = i;
    }
}
function isLetter(gc) {
    return (gc === GC_LOWERCASE_LETTER ||
        gc === GC_MODIFIER_LETTER ||
        gc === GC_OTHER_LETTER ||
        gc === GC_TITLECASE_LETTER ||
        gc === GC_UPPERCASE_LETTER);
}
/** Puts the buffer in the script's own direction; lookups expect that order. */
function ensureNativeDirection(b) {
    const dir = b.direction;
    let hor = scriptDirection(b.script);
    // Numbers in a right-to-left script are kept in their own order.
    if (hor === DIRECTION_RTL && dir === DIRECTION_LTR) {
        let foundNumber = false;
        let foundLetter = false;
        let foundRegional = false;
        for (let i = 0; i < b.len; i++) {
            const gc = b.var2[i] & UPROPS_GC;
            const u = b.glyph[i];
            if (gc === GC_DECIMAL_NUMBER)
                foundNumber = true;
            else if (isLetter(gc)) {
                foundLetter = true;
                break;
            }
            else if (u >= 0x1f1e6 && u <= 0x1f1ff)
                foundRegional = true;
        }
        if ((foundNumber || foundRegional) && !foundLetter)
            hor = DIRECTION_LTR;
    }
    if ((isHorizontal(dir) && dir !== hor && hor !== DIRECTION_INVALID) ||
        (isVertical(dir) && dir !== DIRECTION_TTB)) {
        b.reverseGraphemes();
        b.direction = reverseDirection(b.direction);
    }
}
function rotateChars(plan, font, b, target) {
    const funcs = font.funcs;
    if (isBackward(target)) {
        const rtlmMask = plan.rtlmMask;
        for (let i = 0; i < b.len; i++) {
            const c = mirroring(b.glyph[i]);
            if (c >= 0 && funcs.nominalGlyph(c) !== 0)
                b.glyph[i] = c;
            else
                b.mask[i] = b.mask[i] | rtlmMask;
        }
    }
    if (isVertical(target) && !plan.hasVert) {
        for (let i = 0; i < b.len; i++) {
            const c = verticalForm(b.glyph[i]);
            if (c >= 0 && funcs.nominalGlyph(c) !== 0)
                b.glyph[i] = c;
        }
    }
}
function setupMasks(plan, font, b, features) {
    setupMasksFraction(plan, b);
    plan.complex.setupMasks?.(plan, font, b);
    for (let k = 0; k < features.length; k++) {
        const f = features[k];
        if (isGlobalFeature(f))
            continue;
        const mask = plan.map.mask(f.tag);
        b.setMasks(f.value << plan.map.shift(f.tag), mask, f.start, f.end);
    }
}
/** Digits around a fraction slash get numerator and denominator features. */
function setupMasksFraction(plan, b) {
    if ((b.scratchFlags & SCRATCH_HAS_FRACTION_SLASH) === 0 || !plan.hasFrac)
        return;
    const forward = isForward(b.direction);
    const preMask = forward ? plan.numrMask | plan.fracMask : plan.fracMask | plan.dnomMask;
    const postMask = forward ? plan.fracMask | plan.dnomMask : plan.numrMask | plan.fracMask;
    const len = b.len;
    let i = 0;
    while (i < len) {
        if (b.glyph[i] !== 0x2044) {
            i++;
            continue;
        }
        let start = i;
        while (start > 0 && (b.var2[start - 1] & UPROPS_GC) === GC_DECIMAL_NUMBER)
            start--;
        let end = i + 1;
        while (end < len && (b.var2[end] & UPROPS_GC) === GC_DECIMAL_NUMBER)
            end++;
        if (start === i || end === i + 1) {
            if (start === i)
                b.unsafeToConcat(start, start + 1);
            if (end === i + 1)
                b.unsafeToConcat(end - 1, end);
            i++;
            continue;
        }
        b.unsafeToBreak(start, end);
        for (let j = start; j < i; j++)
            b.mask[j] = b.mask[j] | preMask;
        b.mask[i] = b.mask[i] | plan.fracMask;
        for (let j = i + 1; j < end; j++)
            b.mask[j] = b.mask[j] | postMask;
        i = end;
    }
}
/** Glyph classes from Unicode categories, for fonts without a GDEF class table. */
function synthesizeGlyphClasses(b) {
    for (let i = 0; i < b.len; i++) {
        const v2 = b.var2[i];
        // Hidden marks such as variation selectors must not be skipped as marks.
        const mark = (v2 & UPROPS_GC) === GC_NON_SPACING_MARK && (v2 & UPROPS_IGNORABLE) === 0;
        b.var1[i] = ((b.var1[i] & 0xffff0000) | (mark ? GPROPS_MARK : GPROPS_BASE)) >>> 0;
    }
}
function positionDefault(state, font, b) {
    const funcs = font.funcs;
    const len = b.len;
    if (isHorizontal(b.direction)) {
        for (let i = 0; i < len; i++)
            b.xAdvance[i] = funcs.hAdvance(b.glyph[i]);
    }
    else {
        const origin = state.origin;
        for (let i = 0; i < len; i++) {
            const glyph = b.glyph[i];
            b.yAdvance[i] = funcs.vAdvance(glyph);
            funcs.vOrigin(glyph, origin);
            b.xOffset[i] = b.xOffset[i] - origin[0];
            b.yOffset[i] = b.yOffset[i] - origin[1];
        }
    }
    if (b.scratchFlags & SCRATCH_HAS_SPACE_FALLBACK)
        fallbackSpaces(font, b);
}
function zeroMarkWidthsByGdef(b, adjustOffsets) {
    for (let i = 0; i < b.len; i++) {
        if ((b.var1[i] & GPROPS_MARK) === 0)
            continue;
        if (adjustOffsets) {
            b.xOffset[i] = b.xOffset[i] - b.xAdvance[i];
            b.yOffset[i] = b.yOffset[i] - b.yAdvance[i];
        }
        b.xAdvance[i] = 0;
        b.yAdvance[i] = 0;
    }
}
function positionPlan(state, plan, font, b) {
    const adjustOffsets = plan.adjustMarkPositioningWhenZeroing && isForward(b.direction);
    positionStart(b);
    const zeroWidthMarks = plan.complex.zeroWidthMarks;
    if (plan.zeroMarks && zeroWidthMarks === ZERO_WIDTH_MARKS_BY_GDEF_EARLY)
        zeroMarkWidthsByGdef(b, adjustOffsets);
    if (plan.applyGpos)
        applyLayoutTable(plan, font, GPOS, state.gpos, b);
    else if (plan.applyKerx) {
        state.kernCtx.reset(b);
        aat().applyKerx(state.kernCtx, font, plan.kernMask, plan.requestedKerning);
    }
    if (plan.applyKern) {
        state.kernCtx.reset(b);
        aat().applyKern(state.kernCtx, font, state.kernOffset, plan.kernMask, plan.requestedKerning);
    }
    if (plan.applyTrak)
        aat().applyTrak(font, b);
    if (plan.zeroMarks && zeroWidthMarks === ZERO_WIDTH_MARKS_BY_GDEF_LATE)
        zeroMarkWidthsByGdef(b, adjustOffsets);
    zeroWidthDefaultIgnorables(b);
    positionFinishOffsets(b);
    if (plan.fallbackMarkPositioning) {
        let horizontalDir = plan.direction;
        if (!isHorizontal(horizontalDir)) {
            horizontalDir = scriptDirection(plan.script);
            if (horizontalDir === DIRECTION_INVALID)
                horizontalDir = DIRECTION_LTR;
        }
        positionMarks(font, b, horizontalDir, adjustOffsets);
    }
}
function zeroWidthDefaultIgnorables(b) {
    if ((b.scratchFlags & SCRATCH_HAS_DEFAULT_IGNORABLES) === 0)
        return;
    if (b.flags & (BUFFER_PRESERVE_DEFAULT_IGNORABLES | BUFFER_REMOVE_DEFAULT_IGNORABLES))
        return;
    const horizontal = isHorizontal(b.direction);
    for (let i = 0; i < b.len; i++) {
        if (!isDefaultIgnorableInfo(b.var1[i], b.var2[i]))
            continue;
        b.xAdvance[i] = 0;
        b.yAdvance[i] = 0;
        if (horizontal)
            b.xOffset[i] = 0;
        else
            b.yOffset[i] = 0;
    }
}
/** Shows variation selectors the font could not apply as the not-found glyph, if one is set. */
function dealWithVariationSelectors(b) {
    if ((b.scratchFlags & SCRATCH_HAS_VARIATION_SELECTOR_FALLBACK) === 0)
        return;
    const notFound = b.notFoundVariationSelector;
    if (notFound < 0)
        return;
    for (let i = 0; i < b.len; i++) {
        if (!isVariationSelectorInfo(b.var2[i]))
            continue;
        b.glyph[i] = notFound;
        b.xAdvance[i] = 0;
        b.yAdvance[i] = 0;
        b.xOffset[i] = 0;
        b.yOffset[i] = 0;
        b.setVariationSelector(i, false);
    }
}
function hideDefaultIgnorables(font, b) {
    if ((b.scratchFlags & SCRATCH_HAS_DEFAULT_IGNORABLES) === 0)
        return;
    if (b.flags & BUFFER_PRESERVE_DEFAULT_IGNORABLES)
        return;
    if ((b.flags & BUFFER_REMOVE_DEFAULT_IGNORABLES) === 0) {
        // Ignorables become the invisible glyph, the space by default.
        const invisible = b.invisible >= 0 ? b.invisible : font.funcs.nominalGlyph(0x20);
        if (invisible !== 0) {
            for (let i = 0; i < b.len; i++) {
                if (isDefaultIgnorableInfo(b.var1[i], b.var2[i]))
                    b.glyph[i] = invisible;
            }
            return;
        }
    }
    b.deleteDefaultIgnorables();
}
/** Spreads glyph flags over each cluster and drops the feature mask bits. */
function propagateFlags(b) {
    let andMask = GLYPH_FLAG_DEFINED;
    if ((b.flags & BUFFER_PRODUCE_UNSAFE_TO_CONCAT) === 0)
        andMask &= ~GLYPH_FLAG_UNSAFE_TO_CONCAT;
    const tatweel = (b.flags & BUFFER_PRODUCE_SAFE_TO_INSERT_TATWEEL) !== 0;
    const len = b.len;
    let start = 0;
    for (let i = 1; i <= len; i++) {
        if (i < len && b.cluster[i] === b.cluster[start])
            continue;
        let mask = 0;
        for (let j = start; j < i; j++)
            mask |= b.mask[j];
        mask &= GLYPH_FLAG_DEFINED;
        if (tatweel) {
            // Tatweel is safe only where nothing else is unsafe to break.
            if (mask & GLYPH_FLAG_UNSAFE_TO_BREAK)
                mask &= ~GLYPH_FLAG_SAFE_TO_INSERT_TATWEEL;
            if (mask & GLYPH_FLAG_SAFE_TO_INSERT_TATWEEL)
                mask |= GLYPH_FLAG_UNSAFE_TO_BREAK | GLYPH_FLAG_UNSAFE_TO_CONCAT;
        }
        mask &= andMask;
        for (let j = start; j < i; j++)
            b.mask[j] = mask;
        start = i;
    }
}
