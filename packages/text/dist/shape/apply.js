// Lookup application context: glyph matching, skipping iteration and ligation.
// Ported from HarfRust harfrust/src/ot/apply.rs (e55117d), after HarfBuzz
// hb-ot-layout-gsubgpos.hh.
import { classValue, coverageIndex } from '../layout.js';
import { GC_NON_SPACING_MARK, GC_OTHER_LETTER } from '../unicode/unicode.js';
import { GPROPS_BASE, GPROPS_LIGATED, GPROPS_LIGATURE, GPROPS_MARK, GPROPS_MULTIPLIED, GPROPS_PRESERVE, GPROPS_SUBSTITUTED, isDefaultIgnorableInfo, isZwj, isZwnj, ligComp, ligId, ligNumComps, ligNumCompsInLigation, ligPropsForLigature, ligPropsForMark, UPROPS_GC, UPROPS_HIDDEN, withLigProps, } from './buffer.js';
import { GPOS, GSUB } from './map.js';
export const MAX_NESTING_LEVEL = 64;
export const MAX_CONTEXT_LENGTH = 64;
export const LOOKUP_RIGHT_TO_LEFT = 0x0001;
export const LOOKUP_IGNORE_BASE_GLYPHS = 0x0002;
export const LOOKUP_IGNORE_LIGATURES = 0x0004;
export const LOOKUP_IGNORE_MARKS = 0x0008;
const LOOKUP_IGNORE_FLAGS = 0x000e;
const LOOKUP_USE_MARK_FILTERING_SET = 0x0010;
const LOOKUP_MARK_ATTACHMENT_TYPE_MASK = 0xff00;
/** How a skipping iterator tests a glyph against the next value of its sequence. */
export const MATCH_ANY = 0;
export const MATCH_GLYPH = 1;
export const MATCH_CLASS = 2;
export const MATCH_COVERAGE = 3;
// Matches any glyph, including one that may be skipped.
export const MATCH_ALWAYS = 4;
const RESULT_MATCH = 0;
const RESULT_NOT_MATCH = 1;
const RESULT_SKIP = 2;
export const SKIP_NO = 0;
const SKIP_YES = 1;
const SKIP_MAYBE = 2;
/** Glyph props for a glyph from GDEF: class bit plus the mark attachment class. */
export function gdefGlyphProps(gdef, glyph) {
    if (!gdef)
        return 0;
    switch (gdef.glyphClass(glyph)) {
        case 1:
            return GPROPS_BASE;
        case 2:
            return GPROPS_LIGATURE;
        case 3:
            return (gdef.markAttachClass(glyph) << 8) | GPROPS_MARK;
        default:
            return 0;
    }
}
/** False when the lookup flags tell the lookup to ignore this glyph. */
export function checkGlyphProperty(gdef, glyph, v1, matchProps) {
    const glyphProps = v1 & 0xffff;
    if (glyphProps & matchProps & LOOKUP_IGNORE_FLAGS)
        return false;
    if (glyphProps & GPROPS_MARK) {
        if (matchProps & LOOKUP_USE_MARK_FILTERING_SET)
            return gdef?.markSetCovers(matchProps >>> 16, glyph) === true;
        if (matchProps & LOOKUP_MARK_ATTACHMENT_TYPE_MASK)
            return ((matchProps & LOOKUP_MARK_ATTACHMENT_TYPE_MASK) ===
                (glyphProps & LOOKUP_MARK_ATTACHMENT_TYPE_MASK));
    }
    return true;
}
/** Walks glyphs a lookup may see, skipping the ones its flags ignore. */
export class SkippingIterator {
    idx = 0;
    lookupProps = 0;
    ctx;
    context;
    len = 0;
    syllable = 0;
    kind = MATCH_ANY;
    // Offset of the next u16 value of the sequence being matched.
    values = 0;
    // Class definition offset, or the base that coverage offsets are relative to.
    data = 0;
    ignoreZwnj = false;
    ignoreZwj = false;
    ignoreHidden = false;
    mask = 0;
    perSyllable = false;
    constructor(ctx, context) {
        this.ctx = ctx;
        this.context = context;
    }
    /** Refreshes the matcher settings from the context's current lookup. */
    update() {
        const ctx = this.ctx;
        const gpos = ctx.table === GPOS;
        this.lookupProps = ctx.lookupProps;
        this.ignoreZwnj = gpos || (this.context && ctx.autoZwnj);
        this.ignoreZwj = this.context || ctx.autoZwj;
        this.ignoreHidden = gpos;
        this.mask = this.context ? 0xffffffff : ctx.lookupMask;
        // Per syllable matching is only for GSUB.
        this.perSyllable = ctx.table === GSUB && ctx.perSyllable;
    }
    setMatch(kind, values, data) {
        this.kind = kind;
        this.values = values;
        this.data = data;
    }
    /** Starts before `start`, bounded by the buffer's current length. */
    reset(start) {
        const b = this.ctx.buffer;
        this.idx = start;
        this.len = b.len;
        this.syllable = b.idx < b.len ? b.var1[b.idx] >>> 24 : 0;
    }
    /** `reset` for walking backward over the output. */
    resetBack(start) {
        const b = this.ctx.buffer;
        this.idx = start;
        this.syllable = b.idx < b.len ? b.var1[b.idx] >>> 24 : 0;
    }
    /** Keeps the syllable and length from the last reset. */
    resetFast(start) {
        this.idx = start;
    }
    maySkip(glyph, v1, v2) {
        if (!checkGlyphProperty(this.ctx.gdef, glyph, v1, this.lookupProps))
            return SKIP_YES;
        if (isDefaultIgnorableInfo(v1, v2) &&
            (this.ignoreZwnj || !isZwnj(v2)) &&
            (this.ignoreZwj || !isZwj(v2)) &&
            (this.ignoreHidden || (v2 & UPROPS_HIDDEN) === 0))
            return SKIP_MAYBE;
        return SKIP_NO;
    }
    /** True when the lookup flags alone skip this glyph. */
    mustSkip(glyph, v1, v2) {
        return this.maySkip(glyph, v1, v2) === SKIP_YES;
    }
    matchInfo(glyph, mask, v1, v2) {
        const skip = this.maySkip(glyph, v1, v2);
        if (skip === SKIP_YES)
            return RESULT_SKIP;
        const syllable = this.syllable;
        if ((mask & this.mask) === 0 ||
            (this.perSyllable && syllable !== 0 && syllable !== v1 >>> 24)) {
            return skip === SKIP_NO ? RESULT_NOT_MATCH : RESULT_SKIP;
        }
        if (this.kind === MATCH_ANY)
            return skip === SKIP_NO ? RESULT_MATCH : RESULT_SKIP;
        if (this.kind === MATCH_ALWAYS)
            return RESULT_MATCH;
        const view = this.ctx.view;
        const value = view.getUint16(this.values);
        let matched;
        if (this.kind === MATCH_GLYPH)
            matched = glyph === value;
        else if (this.kind === MATCH_CLASS)
            matched = classValue(view, this.data, glyph) === value;
        else
            matched = value !== 0 && coverageIndex(view, this.data + value, glyph) >= 0;
        if (matched)
            return RESULT_MATCH;
        return skip === SKIP_NO ? RESULT_NOT_MATCH : RESULT_SKIP;
    }
    /** Moves to the next matching glyph of the input. False on a mismatch or at the end. */
    next() {
        const b = this.ctx.buffer;
        const stop = this.len - 1;
        while (this.idx < stop) {
            this.idx++;
            if (!b.chargeOps(1))
                break;
            const i = this.idx;
            if (i >= b.len)
                return false;
            const r = this.matchInfo(b.glyph[i], b.mask[i], b.var1[i], b.var2[i]);
            if (r === RESULT_MATCH) {
                this.values += 2;
                return true;
            }
            if (r === RESULT_NOT_MATCH)
                return false;
        }
        return false;
    }
    /** Moves to the previous matching glyph of the output. */
    prev() {
        const b = this.ctx.buffer;
        const outLen = b.haveOutput ? b.outLen : b.len;
        while (this.idx > 0) {
            this.idx--;
            if (!b.chargeOps(1))
                break;
            const i = this.idx;
            if (i >= outLen)
                return false;
            const r = this.matchInfo(b.oglyph[i], b.omask[i], b.ovar1[i], b.ovar2[i]);
            if (r === RESULT_MATCH) {
                this.values += 2;
                return true;
            }
            if (r === RESULT_NOT_MATCH)
                return false;
        }
        return false;
    }
}
export class ApplyContext {
    table;
    view;
    header;
    gdef;
    font;
    buffer;
    /** Applies lookup `index` at the current position; set by the lookup dispatcher. */
    applyLookup = () => false;
    lookupMask = 1;
    perSyllable = false;
    lookupIndex = 0xffff;
    /** Lookup flags, with the mark filtering set in the high 16 bits. */
    lookupProps = 0xffffffff;
    nestingLeft = MAX_NESTING_LEVEL;
    autoZwnj = true;
    autoZwj = true;
    random = false;
    randomState = 1;
    /** Syllable given to substituted glyphs, or -1. */
    newSyllables = -1;
    lastBase = -1;
    lastBaseUntil = 0;
    input;
    contextIter;
    matchPositions = new Uint32Array(MAX_CONTEXT_LENGTH);
    /** Outputs of `matchInput`. */
    matchEnd = 0;
    totalComponentCount = 0;
    /** Output of `matchBacktrack` and `matchLookahead`. */
    matchStart = 0;
    lookaheadEnd = 0;
    // Match positions of the enclosing lookups while recursing.
    positionStack = [];
    constructor(table, view, header, gdef, font, buffer) {
        this.table = table;
        this.view = view;
        this.header = header;
        this.gdef = gdef;
        this.font = font;
        this.buffer = buffer;
        this.input = new SkippingIterator(this, false);
        this.contextIter = new SkippingIterator(this, true);
    }
    /** Per-shape reset. */
    reset(buffer) {
        this.buffer = buffer;
        this.lookupMask = 1;
        this.perSyllable = false;
        this.lookupIndex = 0xffff;
        this.lookupProps = 0xffffffff;
        this.nestingLeft = MAX_NESTING_LEVEL;
        this.autoZwnj = true;
        this.autoZwj = true;
        this.random = false;
        this.randomState = 1;
        this.newSyllables = -1;
        this.lastBase = -1;
        this.lastBaseUntil = 0;
    }
    setLookupMask(mask) {
        this.lookupMask = mask;
        this.lastBase = -1;
        this.lastBaseUntil = 0;
    }
    updateMatchers() {
        this.input.update();
        this.contextIter.update();
    }
    /** Minimal standard generator, as hb_ot_apply_context_t::random_number. */
    randomNumber() {
        // The product wraps at 32 bits before the modulo, as in the C code.
        this.randomState = (Math.imul(this.randomState, 48271) >>> 0) % 0x7fffffff;
        return this.randomState;
    }
    recurse(lookupIndex) {
        const b = this.buffer;
        if (this.nestingLeft === 0) {
            b.successful = false;
            return false;
        }
        b.maxOps--;
        if (b.maxOps < 0) {
            b.successful = false;
            return false;
        }
        this.nestingLeft--;
        const depth = MAX_NESTING_LEVEL - this.nestingLeft - 1;
        const savedProps = this.lookupProps;
        const savedIndex = this.lookupIndex;
        const savedPositions = this.matchPositions;
        let scratch = this.positionStack[depth];
        if (!scratch) {
            scratch = new Uint32Array(MAX_CONTEXT_LENGTH);
            this.positionStack[depth] = scratch;
        }
        this.matchPositions = scratch;
        this.lookupIndex = lookupIndex;
        const applied = this.applyLookup(this, lookupIndex);
        this.lookupProps = savedProps;
        this.lookupIndex = savedIndex;
        this.updateMatchers();
        this.matchPositions = savedPositions;
        this.nestingLeft++;
        return applied;
    }
    setGlyphClass(glyph, classGuess, ligature, component) {
        const b = this.buffer;
        b.digest.add(glyph);
        if (b.idx >= b.len)
            return;
        let v1 = b.var1[b.idx];
        if (this.newSyllables >= 0)
            v1 = ((v1 & 0x00ffffff) | (this.newSyllables << 24)) >>> 0;
        let props = (v1 & 0xffff) | GPROPS_SUBSTITUTED;
        if (ligature) {
            props |= GPROPS_LIGATED;
            props &= ~GPROPS_MULTIPLIED;
        }
        if (component)
            props |= GPROPS_MULTIPLIED;
        if (this.gdef && this.gdef.glyphClassDef !== 0)
            props = (props & GPROPS_PRESERVE) | gdefGlyphProps(this.gdef, glyph);
        else if (classGuess !== 0)
            props = (props & GPROPS_PRESERVE) | classGuess;
        b.var1[b.idx] = ((v1 & 0xffff0000) | props) >>> 0;
    }
    replaceGlyph(glyph) {
        this.setGlyphClass(glyph, 0, false, false);
        this.buffer.replaceGlyph(glyph);
    }
    replaceGlyphInplace(glyph) {
        this.setGlyphClass(glyph, 0, false, false);
        const b = this.buffer;
        if (b.idx < b.len)
            b.glyph[b.idx] = glyph;
    }
    replaceGlyphWithLigature(glyph, classGuess) {
        this.setGlyphClass(glyph, classGuess, true, false);
        this.buffer.replaceGlyph(glyph);
    }
    outputGlyphForComponent(glyph, classGuess) {
        this.setGlyphClass(glyph, classGuess, false, true);
        this.buffer.outputGlyph(glyph);
    }
    /**
     * Matches `inputLen` more glyphs after the current one against the u16 values at `values`.
     * Fills `matchPositions`, `matchEnd` and `totalComponentCount`.
     */
    matchInput(inputLen, kind, values, data) {
        const b = this.buffer;
        this.matchEnd = 0;
        if (b.idx >= b.len)
            return false;
        const count = inputLen + 1;
        const firstV1 = b.var1[b.idx];
        if (count === 1) {
            this.matchEnd = b.idx + 1;
            this.matchPositions[0] = b.idx;
            this.totalComponentCount = ligNumComps(firstV1);
            return true;
        }
        if (count > MAX_CONTEXT_LENGTH)
            return false;
        const iter = this.input;
        iter.reset(b.idx);
        iter.setMatch(kind, values, data);
        const firstLigId = ligId(firstV1);
        const firstLigComp = ligComp(firstV1);
        let total = 0;
        // 0 not checked, 1 may not skip, 2 may skip.
        let ligbase = 0;
        for (let i = 1; i < count; i++) {
            if (!iter.next()) {
                this.matchEnd = iter.idx + 1;
                return false;
            }
            this.matchPositions[i] = iter.idx;
            const v1 = b.var1[iter.idx];
            const thisLigId = ligId(v1);
            const thisLigComp = ligComp(v1);
            if (firstLigId !== 0 && firstLigComp !== 0) {
                // The first glyph is a mark attached to a ligature component: the rest must be
                // attached to the same component, unless the ligature itself is ignorable.
                if (firstLigId !== thisLigId || firstLigComp !== thisLigComp) {
                    if (ligbase === 0) {
                        let j = b.outLen;
                        let found = false;
                        while (j > 0 && ligId(b.ovar1[j - 1]) === firstLigId) {
                            j--;
                            if (ligComp(b.ovar1[j]) === 0) {
                                found = true;
                                break;
                            }
                        }
                        if (!b.chargeOps(b.outLen - j))
                            return false;
                        ligbase =
                            found &&
                                j < b.outLen &&
                                iter.mustSkip(b.oglyph[j], b.ovar1[j], b.ovar2[j])
                                ? 2
                                : 1;
                    }
                    if (ligbase === 1)
                        return false;
                }
            }
            else if (thisLigId !== 0 && thisLigComp !== 0 && thisLigId !== firstLigId) {
                // The first glyph is free: do not ligate with a mark attached to another ligature.
                return false;
            }
            total += ligNumCompsInLigation(v1);
        }
        this.matchEnd = iter.idx + 1;
        this.totalComponentCount = total + ligNumComps(firstV1);
        this.matchPositions[0] = b.idx;
        return true;
    }
    /** Matches `count` glyphs before the current one. Sets `matchStart`. */
    matchBacktrack(count, kind, values, data) {
        const b = this.buffer;
        if (count === 0) {
            this.matchStart = b.backtrackLen();
            return true;
        }
        const iter = this.contextIter;
        iter.resetBack(b.backtrackLen());
        iter.setMatch(kind, values, data);
        for (let i = 0; i < count; i++) {
            if (!iter.prev()) {
                this.matchStart = Math.max(iter.idx, 1) - 1;
                return false;
            }
        }
        this.matchStart = iter.idx;
        return true;
    }
    /** Matches `count` glyphs from `start`. Sets `lookaheadEnd`. */
    matchLookahead(count, kind, values, data, start) {
        if (count === 0) {
            this.lookaheadEnd = start;
            return true;
        }
        const iter = this.contextIter;
        iter.reset(start - 1);
        iter.setMatch(kind, values, data);
        for (let i = 0; i < count; i++) {
            if (!iter.next()) {
                this.lookaheadEnd = iter.idx + 1;
                return false;
            }
        }
        this.lookaheadEnd = iter.idx + 1;
        return true;
    }
    /**
     * Runs the nested lookups of a matched context rule: `recordCount` SequenceLookupRecords at
     * `records`, over the `inputLen + 1` matched positions.
     */
    applyNested(inputLen, matchEnd, records, recordCount) {
        const b = this.buffer;
        const view = this.view;
        const pos = this.matchPositions;
        let count = inputLen + 1;
        // Positions become absolute output positions, since lookups may change the buffer length.
        const backtrack = b.backtrackLen();
        const shift = backtrack - b.idx;
        for (let j = 0; j < count; j++)
            pos[j] = pos[j] + shift;
        let end = backtrack + matchEnd - b.idx;
        for (let r = 0; r < recordCount && b.successful; r++) {
            const idx = view.getUint16(records + r * 4);
            if (idx >= count) {
                b.chargeOps(1);
                continue;
            }
            const origLen = b.backtrackLen() + b.lookaheadLen();
            // An earlier recursed lookup may have deleted this position.
            if (pos[idx] >= origLen) {
                b.chargeOps(1);
                continue;
            }
            if (!b.moveTo(pos[idx]))
                break;
            if (b.maxOps <= 0)
                break;
            if (!this.recurse(view.getUint16(records + r * 4 + 2)))
                continue;
            const newLen = b.backtrackLen() + b.lookaheadLen();
            let delta = newLen - origLen;
            if (delta === 0)
                continue;
            // The recursed lookup changed the length: shift the later positions to match.
            end += delta;
            if (end < pos[idx]) {
                delta += pos[idx] - end;
                end = pos[idx];
            }
            let next = idx + 1;
            if (delta > 0) {
                if (delta + count > MAX_CONTEXT_LENGTH)
                    break;
            }
            else {
                delta = Math.max(delta, next - count);
                next -= delta;
            }
            pos.copyWithin(next + delta, next, count);
            next += delta;
            count += delta;
            for (let j = idx + 1; j < next; j++)
                pos[j] = pos[j - 1] + 1;
            for (; next < count; next++)
                pos[next] = pos[next] + delta;
        }
        b.moveTo(end);
    }
    /** Replaces the `count` matched glyphs with `ligGlyph`, renumbering attached marks. */
    ligateInput(count, matchEnd, totalComponentCount, ligGlyph) {
        const b = this.buffer;
        const pos = this.matchPositions;
        // A ligature of a base and marks stays a base; of marks only, a mark. In both cases the
        // glyphs keep their ligature ids so later mark attachment still finds its component.
        const firstProps = b.var1[pos[0]];
        let isBaseLigature = (firstProps & GPROPS_BASE) !== 0;
        let isMarkLigature = (firstProps & GPROPS_MARK) !== 0;
        for (let i = 1; i < count; i++) {
            if ((b.var1[pos[i]] & GPROPS_MARK) === 0) {
                isBaseLigature = false;
                isMarkLigature = false;
            }
        }
        b.mergeClusters(b.idx, matchEnd);
        const isLigature = !isBaseLigature && !isMarkLigature;
        const klass = isLigature ? GPROPS_LIGATURE : 0;
        const id = isLigature ? b.allocateLigId() : 0;
        if (b.idx >= b.len)
            return;
        let v1 = b.var1[b.idx];
        let lastLigId = ligId(v1);
        let lastNumComps = ligNumComps(v1);
        let compsSoFar = lastNumComps;
        if (isLigature) {
            v1 = withLigProps(v1, ligPropsForLigature(id, totalComponentCount));
            b.var1[b.idx] = v1;
            if ((b.var2[b.idx] & UPROPS_GC) === GC_NON_SPACING_MARK)
                b.setGeneralCategory(b.idx, GC_OTHER_LETTER);
        }
        this.replaceGlyphWithLigature(ligGlyph, klass);
        for (let i = 1; i < count; i++) {
            while (b.idx < pos[i] && b.successful) {
                if (isLigature) {
                    const cur = b.var1[b.idx];
                    let thisComp = ligComp(cur);
                    if (thisComp === 0)
                        thisComp = lastNumComps;
                    const comp = compsSoFar - lastNumComps + Math.min(thisComp, lastNumComps);
                    b.var1[b.idx] = withLigProps(cur, ligPropsForMark(id, comp));
                }
                b.nextGlyph();
            }
            if (b.idx >= b.len)
                return;
            const cur = b.var1[b.idx];
            lastLigId = ligId(cur);
            lastNumComps = ligNumCompsInLigation(cur);
            compsSoFar += lastNumComps;
            b.skipGlyph();
        }
        if (!isMarkLigature && lastLigId !== 0) {
            // Re-adjust the components of marks that follow the last ligated glyph.
            let walked = 0;
            for (let i = b.idx; i < b.len; i++) {
                const cur = b.var1[i];
                if (lastLigId !== ligId(cur))
                    break;
                walked++;
                const thisComp = ligComp(cur);
                if (thisComp === 0)
                    break;
                const comp = compsSoFar - lastNumComps + Math.min(thisComp, lastNumComps);
                b.var1[i] = withLigProps(cur, ligPropsForMark(id, comp));
            }
            b.chargeOps(walked);
        }
    }
}
