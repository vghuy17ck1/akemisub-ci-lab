// Lookup cache and the driver that runs a plan's lookups over the buffer. Ported from HarfRust
// harfrust/src/ot/lookup/build.rs and ot/layout.rs (e55117d), after HarfBuzz hb-ot-layout.cc.
import { malformed } from '../errors.js';
import { coverageIndex, GPOS_EXTENSION, GSUB_EXTENSION, lookupCount, lookupFlag, lookupOffset, lookupType, markFilteringSet, subtableCount, valueRecordSize, } from '../layout.js';
import { ApplyContext, checkGlyphProperty, gdefGlyphProps, MAX_NESTING_LEVEL } from './apply.js';
import { applyContext } from './context.js';
import { applyGpos } from './gpos.js';
import { applyGsub } from './gsub.js';
import { GSUB } from './map.js';
import { SetDigest } from './set-digest.js';
import { wouldApplySubtable } from './would-apply.js';
const LOOKUP_USE_MARK_FILTERING_SET = 0x0010;
/** A lookup with its subtables resolved through extensions and their coverage digests. */
class CachedLookup {
    props = 0;
    reverse = false;
    count = 0;
    /** Set when applying the lookup read outside the font; it is then skipped. */
    disabled = false;
    digest = new SetDigest();
    offsets;
    coverages;
    types;
    digests = [];
    constructor(capacity) {
        this.offsets = new Int32Array(capacity);
        this.coverages = new Int32Array(capacity);
        this.types = new Uint8Array(capacity);
    }
}
/** Adds every glyph of a coverage table to both digests. */
function addCoverage(view, coverage, a, b) {
    const format = view.getUint16(coverage);
    const count = view.getUint16(coverage + 2);
    if (format === 1) {
        for (let i = 0; i < count; i++) {
            const g = view.getUint16(coverage + 4 + i * 2);
            a.add(g);
            b.add(g);
        }
    }
    else if (format === 2) {
        for (let i = 0; i < count; i++) {
            const first = view.getUint16(coverage + 4 + i * 6);
            const last = view.getUint16(coverage + 6 + i * 6);
            a.addRange(first, last);
            b.addRange(first, last);
        }
    }
}
/** Reads the last byte of `count` records of `size` bytes at `at`; throws when out of bounds. */
function span(view, at, count, size) {
    const end = at + count * size;
    if (end > at)
        view.getUint8(end - 1);
    return end;
}
/** Shallow check of a context or chained context subtable (GSUB 5 and 6, GPOS 7 and 8). */
function contextValid(view, chained, subtable) {
    const format = view.getUint16(subtable);
    if (format === 1) {
        span(view, subtable + 6, view.getUint16(subtable + 4), 2);
        return true;
    }
    if (format === 2) {
        const sets = subtable + (chained ? 10 : 6);
        span(view, sets + 2, view.getUint16(sets), 2);
        return true;
    }
    if (format !== 3)
        return false;
    if (!chained) {
        const coverages = span(view, subtable + 6, view.getUint16(subtable + 2), 2);
        span(view, coverages, view.getUint16(subtable + 4), 4);
        return true;
    }
    let p = span(view, subtable + 4, view.getUint16(subtable + 2), 2);
    p = span(view, p + 2, view.getUint16(p), 2);
    p = span(view, p + 2, view.getUint16(p), 2);
    span(view, p + 2, view.getUint16(p), 4);
    return true;
}
/**
 * Shallow check of a subtable, as read-fonts does on reading one: the format is known and the
 * arrays in its header fit in the table. Throws RangeError when they do not.
 */
function subtableValid(view, gsub, type, subtable) {
    const format = view.getUint16(subtable);
    const contextType = gsub ? 5 : 7;
    if (type === contextType)
        return contextValid(view, false, subtable);
    if (type === contextType + 1)
        return contextValid(view, true, subtable);
    if (gsub) {
        switch (type) {
            case 1:
                if (format === 1)
                    view.getUint16(subtable + 4);
                else if (format === 2)
                    span(view, subtable + 6, view.getUint16(subtable + 4), 2);
                else
                    return false;
                return true;
            case 2:
            case 3:
            case 4:
                if (format !== 1)
                    return false;
                span(view, subtable + 6, view.getUint16(subtable + 4), 2);
                return true;
            case 8: {
                if (format !== 1)
                    return false;
                let p = span(view, subtable + 6, view.getUint16(subtable + 4), 2);
                p = span(view, p + 2, view.getUint16(p), 2);
                span(view, p + 2, view.getUint16(p), 2);
                return true;
            }
            default:
                return false;
        }
    }
    switch (type) {
        case 1: {
            const size = valueRecordSize(view.getUint16(subtable + 4));
            if (format === 1)
                span(view, subtable + 6, 1, size);
            else if (format === 2)
                span(view, subtable + 8, view.getUint16(subtable + 6), size);
            else
                return false;
            return true;
        }
        case 2: {
            const size = valueRecordSize(view.getUint16(subtable + 4)) +
                valueRecordSize(view.getUint16(subtable + 6));
            if (format === 1)
                span(view, subtable + 10, view.getUint16(subtable + 8), 2);
            else if (format === 2)
                span(view, subtable + 16, view.getUint16(subtable + 12) * view.getUint16(subtable + 14), size);
            else
                return false;
            return true;
        }
        case 3:
            if (format !== 1)
                return false;
            span(view, subtable + 6, view.getUint16(subtable + 4), 4);
            return true;
        case 4:
        case 5:
        case 6:
            if (format !== 1)
                return false;
            view.getUint16(subtable + 10);
            return true;
        default:
            return false;
    }
}
/** The lookups of one GSUB or GPOS table, built on first use. */
export class LookupTable {
    table;
    view;
    header;
    cache = [];
    lookupTotal;
    errors;
    /** Lookups and subtables that cannot be read are left out and reported in `errors`. */
    constructor(table, view, header, errors) {
        this.table = table;
        this.errors = errors;
        this.view = view;
        this.header = header;
        let total = 0;
        try {
            total = lookupCount(view, header.lookupList);
        }
        catch (e) {
            if (!(e instanceof RangeError))
                throw e;
        }
        this.lookupTotal = total;
    }
    get(index) {
        if (index >= this.lookupTotal)
            return undefined;
        let lookup = this.cache[index];
        if (lookup === undefined) {
            lookup = null;
            try {
                lookup = this.build(index);
            }
            catch (e) {
                if (!(e instanceof RangeError))
                    throw e;
                this.report(`lookup ${index} lies outside the table`);
            }
            this.cache[index] = lookup;
        }
        return lookup ?? undefined;
    }
    build(index) {
        const view = this.view;
        const offset = lookupOffset(view, this.header.lookupList, index);
        if (offset === 0)
            return null;
        const rawType = lookupType(view, offset);
        const flag = lookupFlag(view, offset);
        const count = subtableCount(view, offset);
        const gsub = this.table === GSUB;
        const extension = gsub ? GSUB_EXTENSION : GPOS_EXTENSION;
        const contextType = gsub ? 5 : 7;
        const lookup = new CachedLookup(count);
        lookup.props = flag;
        if (flag & LOOKUP_USE_MARK_FILTERING_SET)
            lookup.props = (flag | (markFilteringSet(view, offset) << 16)) >>> 0;
        let first = true;
        for (let i = 0; i < count; i++) {
            // A subtable that cannot be read is left out; the rest of the lookup still applies.
            try {
                let type = rawType;
                let subtable = offset + view.getUint16(offset + 6 + i * 2);
                if (type === extension) {
                    type = view.getUint16(subtable + 2);
                    if (type === extension)
                        continue;
                    subtable += view.getUint32(subtable + 4);
                }
                const reverse = gsub && type === 8;
                if (first) {
                    lookup.reverse = reverse;
                    first = false;
                }
                else if (reverse !== lookup.reverse)
                    continue;
                let rel = 2;
                if ((type === contextType || type === contextType + 1) && view.getUint16(subtable) === 3) {
                    if (type === contextType) {
                        if (view.getUint16(subtable + 2) === 0)
                            continue;
                        rel = 6;
                    }
                    else {
                        rel = 4 + view.getUint16(subtable + 2) * 2;
                        if (view.getUint16(subtable + rel) === 0)
                            continue;
                        rel += 2;
                    }
                }
                if (!subtableValid(view, gsub, type, subtable))
                    continue;
                const coverageRel = view.getUint16(subtable + rel);
                if (coverageRel === 0)
                    continue;
                const coverage = subtable + coverageRel;
                const digest = new SetDigest();
                addCoverage(view, coverage, digest, lookup.digest);
                const n = lookup.count++;
                lookup.offsets[n] = subtable;
                lookup.coverages[n] = coverage;
                lookup.types[n] = type;
                lookup.digests[n] = digest;
            }
            catch (e) {
                if (!(e instanceof RangeError))
                    throw e;
                this.report(`lookup ${index} subtable ${i} lies outside the table`);
            }
        }
        return lookup;
    }
    report(message) {
        this.errors.push(malformed(this.table === GSUB ? 'GSUB' : 'GPOS', message));
    }
    /** Whether lookup `index` would substitute `glyphs[0..count)` (HarfBuzz would_apply). */
    wouldApply(index, glyphs, count, zeroContext) {
        const lookup = this.get(index);
        if (!lookup || count === 0 || !lookup.digest.mayHave(glyphs[0]))
            return false;
        for (let i = 0; i < lookup.count; i++) {
            const type = lookup.types[i];
            const subtable = lookup.offsets[i];
            const coverage = lookup.coverages[i];
            try {
                if (wouldApplySubtable(this.view, type, subtable, coverage, glyphs, count, zeroContext))
                    return true;
            }
            catch (e) {
                if (!(e instanceof RangeError))
                    throw e;
            }
        }
        return false;
    }
    /** Applies a lookup's first matching subtable at the current glyph. */
    apply(ctx, lookup) {
        const b = ctx.buffer;
        const count = lookup.count;
        if (!b.chargeOps(1 + (count >> 6)))
            return false;
        if (b.idx >= b.len)
            return false;
        const view = this.view;
        const glyph = b.glyph[b.idx];
        const gsub = this.table === GSUB;
        const contextType = gsub ? 5 : 7;
        for (let i = 0; i < count; i++) {
            // a single subtable has the lookup's own digest
            if (count > 1 && !lookup.digests[i].mayHave(glyph))
                continue;
            const index = coverageIndex(view, lookup.coverages[i], glyph);
            if (index < 0)
                continue;
            const type = lookup.types[i];
            const subtable = lookup.offsets[i];
            let applied;
            if (type === contextType)
                applied = applyContext(ctx, false, subtable, index);
            else if (type === contextType + 1)
                applied = applyContext(ctx, true, subtable, index);
            else if (gsub)
                applied = applyGsub(ctx, type, subtable, index);
            else
                applied = applyGpos(ctx, type, subtable, index);
            if (applied)
                return true;
        }
        return false;
    }
    /** Entry for lookups called from contextual rules. */
    applyNested = (ctx, index) => {
        const lookup = this.get(index);
        if (!lookup || lookup.disabled)
            return false;
        ctx.lookupProps = lookup.props;
        ctx.updateMatchers();
        return this.apply(ctx, lookup);
    };
}
/** One table of a font ready to run: its lookups and the apply context. */
export class TableApplier {
    lookups;
    ctx;
    font;
    constructor(table, font, header, buffer) {
        this.font = font;
        this.lookups = new LookupTable(table, header.view, header, font.tableErrors);
        this.ctx = new ApplyContext(table, header.view, header, font.gdef, font, buffer);
        this.ctx.applyLookup = this.lookups.applyNested;
    }
    /** Runs one lookup over the whole buffer (apply_string). */
    applyString(lookup, index) {
        const ctx = this.ctx;
        const b = ctx.buffer;
        if (b.len === 0 || ctx.lookupMask === 0)
            return;
        if (!b.chargeOps(b.len))
            return;
        ctx.lookupProps = lookup.props;
        ctx.updateMatchers();
        const inPlace = this.lookups.table !== GSUB || lookup.reverse;
        try {
            if (!lookup.reverse) {
                if (!inPlace)
                    b.clearOutput();
                b.idx = 0;
                this.applyForward(lookup);
            }
            else {
                b.idx = b.len - 1;
                this.applyBackward(lookup);
            }
        }
        catch (e) {
            if (!(e instanceof RangeError))
                throw e;
            // The lookup points outside the font. Keep what was shaped and stop using it.
            lookup.disabled = true;
            ctx.nestingLeft = MAX_NESTING_LEVEL;
            this.lookups.report(`lookup ${index} reads outside the table`);
        }
        if (!inPlace)
            b.sync();
    }
    applyForward(lookup) {
        const ctx = this.ctx;
        const b = ctx.buffer;
        const gdef = ctx.gdef;
        const digest = lookup.digest;
        const mask = ctx.lookupMask;
        const props = ctx.lookupProps;
        while (b.successful) {
            let j = b.idx;
            const len = b.len;
            while (j < len) {
                const glyph = b.glyph[j];
                if (digest.mayHave(glyph) &&
                    (b.mask[j] & mask) !== 0 &&
                    checkGlyphProperty(gdef, glyph, b.var1[j], props))
                    break;
                j++;
            }
            if (j > b.idx)
                b.nextGlyphs(j - b.idx);
            if (b.idx >= b.len)
                break;
            if (!this.lookups.apply(ctx, lookup))
                b.nextGlyph();
        }
    }
    applyBackward(lookup) {
        const ctx = this.ctx;
        const b = ctx.buffer;
        const gdef = ctx.gdef;
        const digest = lookup.digest;
        const mask = ctx.lookupMask;
        const props = ctx.lookupProps;
        while (b.successful) {
            let j = b.idx;
            while (j >= 0) {
                const glyph = b.glyph[j];
                if (digest.mayHave(glyph) &&
                    (b.mask[j] & mask) !== 0 &&
                    checkGlyphProperty(gdef, glyph, b.var1[j], props))
                    break;
                j--;
            }
            if (j < 0) {
                b.idx = 0;
                break;
            }
            b.idx = j;
            this.lookups.apply(ctx, lookup);
            if (j === 0)
                break;
            b.idx = j - 1;
        }
    }
}
/**
 * Runs every stage of one table: its lookups, then its pause. `applier` is undefined when the
 * font lacks the table; pauses still run.
 */
export function applyLayoutTable(plan, font, table, applier, buffer) {
    const stages = plan.map.stages[table];
    const lookups = plan.map.lookups[table];
    if (applier)
        applier.ctx.reset(buffer);
    let i = 0;
    for (let s = 0; s < stages.length; s++) {
        const stage = stages[s];
        if (applier) {
            const ctx = applier.ctx;
            for (; i < stage.lastLookup; i++) {
                const entry = lookups[i];
                if (!entry)
                    continue;
                const lookup = applier.lookups.get(entry.index);
                if (!lookup || lookup.disabled)
                    continue;
                if (!lookup.digest.mayIntersect(buffer.digest))
                    continue;
                ctx.lookupIndex = entry.index;
                ctx.setLookupMask(entry.mask);
                ctx.autoZwj = entry.autoZwj;
                ctx.autoZwnj = entry.autoZwnj;
                ctx.random = entry.random;
                ctx.perSyllable = entry.perSyllable;
                applier.applyString(lookup, entry.index);
            }
        }
        i = stage.lastLookup;
        if (stage.pause?.(plan, font, buffer))
            buffer.updateDigest();
    }
}
/** Sets GDEF glyph classes, clears ligature state and fills the buffer digest. */
export function substituteStart(font, buffer) {
    const gdef = font.gdef;
    const digest = buffer.digest;
    digest.clear();
    const len = buffer.len;
    for (let i = 0; i < len; i++) {
        const glyph = buffer.glyph[i];
        digest.add(glyph);
        buffer.var1[i] = gdefGlyphProps(gdef, glyph);
    }
}
