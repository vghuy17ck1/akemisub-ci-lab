// GPOS lookup types 1 to 6 and the attachment pass. Ported from HarfRust
// harfrust/src/ot/lookup/gpos.rs and ot/gpos/mod.rs (e55117d). Anchor rounding and Device
// tables follow HarfBuzz 15.0.0 (OT/Layout/GPOS), which libass drives with a ppem set.
import { classValue, coverageIndex, devicePixels, valueRecordSize } from '../layout.js';
import { LOOKUP_IGNORE_MARKS, LOOKUP_RIGHT_TO_LEFT, MATCH_ANY, } from './apply.js';
import { ATTACH_TYPE_CURSIVE, ATTACH_TYPE_MARK, DIRECTION_BTT, DIRECTION_LTR, DIRECTION_RTL, DIRECTION_TTB, GPROPS_MARK, GPROPS_MULTIPLIED, isBackward, isHorizontal, ligComp, ligId, SCRATCH_HAS_GPOS_ATTACHMENT, } from './buffer.js';
import { roundf } from './font.js';
const LOOKUP_IGNORE_FLAGS = 0x000e;
// Anchor coordinates as C floats: [x, y].
const anchorA = new Float32Array(2);
const anchorB = new Float32Array(2);
// Links walked by reverseCursiveMinorOffset: glyph index, chain and attach type per link.
let cursiveLinks = new Int32Array(48);
/** Applies one GPOS subtable at the current glyph, whose coverage index is `index`. */
export function applyGpos(ctx, type, subtable, index) {
    const view = ctx.view;
    const b = ctx.buffer;
    const format = view.getUint16(subtable);
    switch (type) {
        case 1: {
            const valueFormat = view.getUint16(subtable + 4);
            if (format === 1) {
                applyValue(ctx, b.idx, subtable + 6, valueFormat, subtable);
            }
            else {
                if (index >= view.getUint16(subtable + 6))
                    return false;
                const record = subtable + 8 + index * valueRecordSize(valueFormat);
                applyValue(ctx, b.idx, record, valueFormat, subtable);
            }
            b.idx++;
            return true;
        }
        case 2:
            return format === 1 ? applyPair1(ctx, subtable, index) : applyPair2(ctx, subtable);
        case 3:
            return applyCursive(ctx, subtable, index);
        case 4:
            return applyMarkBase(ctx, subtable, index);
        case 5:
            return applyMarkLigature(ctx, subtable, index);
        case 6:
            return applyMarkMark(ctx, subtable, index);
        default:
            return false;
    }
}
/** Adds a ValueRecord to position `idx`. True when it changed something. */
function applyValue(ctx, idx, record, format, base) {
    const view = ctx.view;
    const b = ctx.buffer;
    const font = ctx.font;
    const horizontal = isHorizontal(b.direction);
    let p = record;
    let worked = false;
    if (format & 0x01) {
        const v = view.getInt16(p);
        p += 2;
        b.xOffset[idx] = b.xOffset[idx] + font.emScaleX(v);
        worked = worked || v !== 0;
    }
    if (format & 0x02) {
        const v = view.getInt16(p);
        p += 2;
        b.yOffset[idx] = b.yOffset[idx] + font.emScaleY(v);
        worked = worked || v !== 0;
    }
    if (format & 0x04) {
        const v = view.getInt16(p);
        p += 2;
        if (horizontal) {
            b.xAdvance[idx] = b.xAdvance[idx] + font.emScaleX(v);
            worked = worked || v !== 0;
        }
    }
    if (format & 0x08) {
        const v = view.getInt16(p);
        p += 2;
        if (!horizontal) {
            // Advances grow downward in vertical text, font units upward.
            b.yAdvance[idx] = b.yAdvance[idx] - font.emScaleY(v);
            worked = worked || v !== 0;
        }
    }
    if ((format & 0xf0) === 0)
        return worked;
    const useX = font.xPpem !== 0;
    const useY = font.yPpem !== 0;
    if (!useX && !useY)
        return worked;
    if (format & 0x10) {
        const rel = view.getUint16(p);
        p += 2;
        if (useX && rel !== 0) {
            const d = font.deviceX(devicePixels(view, base + rel, font.xPpem));
            b.xOffset[idx] = b.xOffset[idx] + d;
            worked = true;
        }
    }
    if (format & 0x20) {
        const rel = view.getUint16(p);
        p += 2;
        if (useY && rel !== 0) {
            const d = font.deviceY(devicePixels(view, base + rel, font.yPpem));
            b.yOffset[idx] = b.yOffset[idx] + d;
            worked = true;
        }
    }
    if (format & 0x40) {
        const rel = view.getUint16(p);
        p += 2;
        if (horizontal && useX && rel !== 0) {
            const d = font.deviceX(devicePixels(view, base + rel, font.xPpem));
            b.xAdvance[idx] = b.xAdvance[idx] + d;
            worked = true;
        }
    }
    if (format & 0x80) {
        const rel = view.getUint16(p);
        if (!horizontal && useY && rel !== 0) {
            const d = font.deviceY(devicePixels(view, base + rel, font.yPpem));
            b.yAdvance[idx] = b.yAdvance[idx] - d;
            worked = true;
        }
    }
    return worked;
}
/** Index of the glyph the current one pairs with, or -1. */
function secondGlyph(ctx) {
    const iter = ctx.input;
    iter.reset(ctx.buffer.idx);
    iter.setMatch(MATCH_ANY, 0, 0);
    if (iter.next())
        return iter.idx;
    // Without a second glyph, a match would depend on the glyphs the search passed.
    ctx.buffer.unsafeToConcat(ctx.buffer.idx, iter.idx + 1);
    return -1;
}
function applyPair(ctx, second, value1, format1, value2, format2, base) {
    const b = ctx.buffer;
    const worked1 = format1 !== 0 && applyValue(ctx, b.idx, value1, format1, base);
    const worked2 = format2 !== 0 && applyValue(ctx, second, value2, format2, base);
    // Even a zero record is a hazard: another second glyph could select a non-zero one.
    if (worked1 || worked2)
        b.unsafeToBreak(b.idx, second + 1);
    else
        b.unsafeToConcat(b.idx, second + 1);
    let next = second;
    if (format2 !== 0) {
        // The second glyph was positioned too, so it cannot start another pair.
        next++;
        b.unsafeToBreak(b.idx, next + 1);
    }
    b.idx = next;
    return true;
}
function applyPair1(ctx, subtable, index) {
    const view = ctx.view;
    const b = ctx.buffer;
    const second = secondGlyph(ctx);
    if (second < 0)
        return false;
    const format1 = view.getUint16(subtable + 4);
    const format2 = view.getUint16(subtable + 6);
    if (index >= view.getUint16(subtable + 8))
        return false;
    const rel = view.getUint16(subtable + 10 + index * 2);
    if (rel === 0)
        return false;
    const set = subtable + rel;
    const size1 = valueRecordSize(format1);
    const recordSize = 2 + size1 + valueRecordSize(format2);
    const glyph = b.glyph[second];
    let lo = 0;
    let hi = view.getUint16(set);
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        const record = set + 2 + mid * recordSize;
        const g = view.getUint16(record);
        if (g < glyph)
            lo = mid + 1;
        else if (g > glyph)
            hi = mid;
        else
            return applyPair(ctx, second, record + 2, format1, record + 2 + size1, format2, set);
    }
    b.unsafeToConcat(b.idx, second + 1);
    return false;
}
function applyPair2(ctx, subtable) {
    const view = ctx.view;
    const b = ctx.buffer;
    const second = secondGlyph(ctx);
    if (second < 0)
        return false;
    const format1 = view.getUint16(subtable + 4);
    const format2 = view.getUint16(subtable + 6);
    const classDef1 = view.getUint16(subtable + 8);
    const classDef2 = view.getUint16(subtable + 10);
    const class1Count = view.getUint16(subtable + 12);
    const class2Count = view.getUint16(subtable + 14);
    const class1 = classValue(view, classDef1 === 0 ? 0 : subtable + classDef1, b.glyph[b.idx]);
    const class2 = classValue(view, classDef2 === 0 ? 0 : subtable + classDef2, b.glyph[second]);
    if (class1 >= class1Count || class2 >= class2Count) {
        b.unsafeToConcat(b.idx, second + 1);
        return false;
    }
    const size1 = valueRecordSize(format1);
    const recordSize = size1 + valueRecordSize(format2);
    const record = subtable + 16 + (class1 * class2Count + class2) * recordSize;
    return applyPair(ctx, second, record, format1, record + size1, format2, subtable);
}
/** Reads an anchor in output units as C floats, with Device deltas when a ppem is set. */
function readAnchorF(ctx, anchor, out) {
    const view = ctx.view;
    const font = ctx.font;
    let x = font.emFScaleX(view.getInt16(anchor + 2));
    let y = font.emFScaleY(view.getInt16(anchor + 4));
    if (view.getUint16(anchor) === 3) {
        const xDevice = view.getUint16(anchor + 6);
        const yDevice = view.getUint16(anchor + 8);
        if (font.xPpem !== 0 && xDevice !== 0)
            x = Math.fround(x + font.deviceX(devicePixels(view, anchor + xDevice, font.xPpem)));
        if (font.yPpem !== 0 && yDevice !== 0)
            y = Math.fround(y + font.deviceY(devicePixels(view, anchor + yDevice, font.yPpem)));
    }
    out[0] = x;
    out[1] = y;
}
function applyCursive(ctx, subtable, index) {
    const view = ctx.view;
    const b = ctx.buffer;
    const count = view.getUint16(subtable + 4);
    if (index >= count)
        return false;
    const entryRel = view.getUint16(subtable + 6 + index * 4);
    if (entryRel === 0)
        return false;
    const iter = ctx.input;
    iter.resetFast(b.idx);
    iter.setMatch(MATCH_ANY, 0, 0);
    if (!iter.prev()) {
        b.unsafeToConcatFromOutbuffer(Math.max(iter.idx, 1) - 1, b.idx + 1);
        return false;
    }
    const i = iter.idx;
    const coverage = subtable + view.getUint16(subtable + 2);
    const prevIndex = coverageIndex(view, coverage, b.glyph[i]);
    if (prevIndex < 0)
        return false;
    const exitRel = prevIndex >= count ? 0 : view.getUint16(subtable + 6 + prevIndex * 4 + 2);
    if (exitRel === 0) {
        b.unsafeToConcatFromOutbuffer(i, b.idx + 1);
        return false;
    }
    const j = b.idx;
    b.unsafeToBreak(i, j + 1);
    readAnchorF(ctx, subtable + exitRel, anchorA);
    readAnchorF(ctx, subtable + entryRel, anchorB);
    const exitX = anchorA[0];
    const exitY = anchorA[1];
    const entryX = anchorB[0];
    const entryY = anchorB[1];
    const direction = b.direction;
    // Main-direction adjustment.
    if (direction === DIRECTION_LTR) {
        b.xAdvance[i] = roundf(exitX) + b.xOffset[i];
        const d = roundf(entryX) + b.xOffset[j];
        b.xAdvance[j] = b.xAdvance[j] - d;
        b.xOffset[j] = b.xOffset[j] - d;
    }
    else if (direction === DIRECTION_RTL) {
        const d = roundf(exitX) + b.xOffset[i];
        b.xAdvance[i] = b.xAdvance[i] - d;
        b.xOffset[i] = b.xOffset[i] - d;
        b.xAdvance[j] = roundf(entryX) + b.xOffset[j];
    }
    else if (direction === DIRECTION_TTB) {
        b.yAdvance[i] = roundf(exitY) + b.yOffset[i];
        const d = roundf(entryY) + b.yOffset[j];
        b.yAdvance[j] = b.yAdvance[j] - d;
        b.yOffset[j] = b.yOffset[j] - d;
    }
    else if (direction === DIRECTION_BTT) {
        const d = roundf(exitY) + b.yOffset[i];
        b.yAdvance[i] = b.yAdvance[i] - d;
        b.yOffset[i] = b.yOffset[i] - d;
        b.yAdvance[j] = roundf(entryY);
    }
    // Cross-direction adjustment: the child aligns itself against its parent. With the
    // RightToLeft flag the earlier glyph is the child.
    let child = i;
    let parent = j;
    let xOffset = roundf(Math.fround(entryX - exitX));
    let yOffset = roundf(Math.fround(entryY - exitY));
    if ((ctx.lookupProps & LOOKUP_RIGHT_TO_LEFT) === 0) {
        child = j;
        parent = i;
        xOffset = -xOffset;
        yOffset = -yOffset;
    }
    // If the child was attached elsewhere, turn its old chain around so that it follows.
    reverseCursiveMinorOffset(b, child, parent);
    const chain = parent - child;
    if (chain < -32767 || chain > 32767) {
        b.attachChain[child] = 0;
        b.idx++;
        return true;
    }
    b.attachChain[child] = chain;
    b.attachType[child] = ATTACH_TYPE_CURSIVE;
    b.scratchFlags |= SCRATCH_HAS_GPOS_ATTACHMENT;
    const horizontal = isHorizontal(direction);
    if (horizontal)
        b.yOffset[child] = yOffset;
    else
        b.xOffset[child] = xOffset;
    // If the parent was attached to the child, separate them.
    if (b.attachChain[parent] === -chain) {
        b.attachChain[parent] = 0;
        if (horizontal)
            b.yOffset[parent] = 0;
        else
            b.xOffset[parent] = 0;
    }
    b.idx++;
    return true;
}
function reverseCursiveMinorOffset(b, start, newParent) {
    const horizontal = isHorizontal(b.direction);
    let n = 0;
    let i = start;
    for (;;) {
        const chain = b.attachChain[i];
        const type = b.attachType[i];
        if (chain === 0 || (type & ATTACH_TYPE_CURSIVE) === 0)
            break;
        b.attachChain[i] = 0;
        const j = i + chain;
        // Stop at the end of the buffer or when the new parent is on the old chain.
        if (j < 0 || j >= b.len || j === newParent)
            break;
        if (n + 3 > cursiveLinks.length) {
            const grown = new Int32Array(cursiveLinks.length * 2);
            grown.set(cursiveLinks);
            cursiveLinks = grown;
        }
        cursiveLinks[n] = i;
        cursiveLinks[n + 1] = chain;
        cursiveLinks[n + 2] = type;
        n += 3;
        i = j;
    }
    b.chargeOps(n / 3);
    for (n -= 3; n >= 0; n -= 3) {
        i = cursiveLinks[n];
        const chain = cursiveLinks[n + 1];
        const j = i + chain;
        if (horizontal)
            b.yOffset[j] = -b.yOffset[i];
        else
            b.xOffset[j] = -b.xOffset[i];
        b.attachChain[j] = -chain;
        b.attachType[j] = cursiveLinks[n + 2];
    }
}
/** Cross-direction offset of a glyph, summed through its cursive chain. */
function resolveCrossOffset(b, pos) {
    const horizontal = isHorizontal(b.direction);
    let offset = (horizontal ? b.yOffset[pos] : b.xOffset[pos]);
    while (b.attachType[pos] & ATTACH_TYPE_CURSIVE) {
        const chain = b.attachChain[pos];
        if (chain === 0)
            break;
        if (!b.chargeOps(1))
            break;
        const parent = pos + chain;
        if (parent < 0 || parent >= b.len)
            break;
        pos = parent;
        offset += (horizontal ? b.yOffset[pos] : b.xOffset[pos]);
    }
    return offset;
}
/** Attaches the current mark to the glyph at `glyphPos` (apply_mark_attachment). */
function attachMark(ctx, markAnchor, glyphAnchor, glyphPos) {
    const b = ctx.buffer;
    const idx = b.idx;
    b.unsafeToBreak(glyphPos, idx + 1);
    readAnchorF(ctx, markAnchor, anchorA);
    readAnchorF(ctx, glyphAnchor, anchorB);
    const baseOffset = resolveCrossOffset(b, glyphPos);
    const chain = glyphPos - idx;
    if (chain < -32768 || chain > 32767) {
        b.attachChain[idx] = 0;
        b.idx++;
        return true;
    }
    b.attachChain[idx] = chain;
    b.attachType[idx] = ATTACH_TYPE_MARK;
    let x = roundf(Math.fround(anchorB[0] - anchorA[0]));
    let y = roundf(Math.fround(anchorB[1] - anchorA[1]));
    if (isHorizontal(b.direction))
        y += baseOffset;
    else
        x += baseOffset;
    b.xOffset[idx] = x;
    b.yOffset[idx] = y;
    b.scratchFlags |= SCRATCH_HAS_GPOS_ATTACHMENT;
    b.idx++;
    return true;
}
function acceptBase(b, idx) {
    const v1 = b.var1[idx];
    // A component of a multiplied glyph is a base only when it is the first of its sequence.
    if ((v1 & GPROPS_MULTIPLIED) === 0 || ligComp(v1) === 0 || idx === 0)
        return true;
    const prev = b.var1[idx - 1];
    return ((prev & GPROPS_MARK) !== 0 ||
        (prev & GPROPS_MULTIPLIED) === 0 ||
        ligId(v1) !== ligId(prev) ||
        ligComp(v1) !== ligComp(prev) + 1);
}
function acceptLigature(b, idx) {
    const v1 = b.var1[idx];
    return (v1 & GPROPS_MULTIPLIED) === 0 || ligComp(v1) === 0;
}
/**
 * Finds the base or ligature the current mark attaches to, searching back over marks. The last
 * result is kept on the context while the lookup moves forward.
 */
function findMarkBase(ctx, ligature, coverage) {
    const b = ctx.buffer;
    const view = ctx.view;
    if (ctx.lastBaseUntil > b.idx) {
        ctx.lastBaseUntil = 0;
        ctx.lastBase = -1;
    }
    let lastBase = ctx.lastBase;
    const mask = ctx.lookupMask;
    const iter = ctx.input;
    iter.lookupProps = LOOKUP_IGNORE_MARKS;
    for (let j = b.idx; j > ctx.lastBaseUntil; j--) {
        if (!b.chargeOps(1))
            break;
        const k = j - 1;
        const glyph = b.glyph[k];
        const v1 = b.var1[k];
        // A candidate is any glyph that is not a mark, ignorable or masked out.
        if (iter.maySkip(glyph, v1, b.var2[k]) !== 0)
            continue;
        if ((b.mask[k] & mask) === 0)
            continue;
        const accepted = ligature ? acceptLigature(b, k) : acceptBase(b, k);
        if (!accepted && coverageIndex(view, coverage, glyph) < 0)
            continue;
        lastBase = k;
        break;
    }
    iter.lookupProps = ctx.lookupProps;
    ctx.lastBaseUntil = b.idx;
    ctx.lastBase = lastBase;
    if (lastBase === -1)
        b.unsafeToConcatFromOutbuffer(0, b.idx + 1);
    return lastBase;
}
/** Anchor offset for a mark from a MarkArray, or 0. The mark class goes to `markClass[0]`. */
const markClass = new Int32Array(1);
function markAnchor(view, markArray, index) {
    if (index >= view.getUint16(markArray))
        return 0;
    const record = markArray + 2 + index * 4;
    markClass[0] = view.getUint16(record);
    const rel = view.getUint16(record + 2);
    return rel === 0 ? 0 : markArray + rel;
}
/** Anchor at (row, column) of an anchor matrix of `columns` columns, or 0. */
function matrixAnchor(view, matrix, row, column, columns) {
    if (row >= view.getUint16(matrix) || column >= columns)
        return 0;
    const rel = view.getUint16(matrix + 2 + (row * columns + column) * 2);
    return rel === 0 ? 0 : matrix + rel;
}
function applyMarkBase(ctx, subtable, index) {
    const view = ctx.view;
    const b = ctx.buffer;
    const coverageRel = view.getUint16(subtable + 4);
    if (coverageRel === 0)
        return false;
    const coverage = subtable + coverageRel;
    const basePos = findMarkBase(ctx, false, coverage);
    if (basePos < 0)
        return false;
    const baseIndex = coverageIndex(view, coverage, b.glyph[basePos]);
    if (baseIndex < 0) {
        b.unsafeToConcatFromOutbuffer(basePos, b.idx + 1);
        return false;
    }
    const classCount = view.getUint16(subtable + 6);
    const markArray = view.getUint16(subtable + 8);
    const baseArray = view.getUint16(subtable + 10);
    if (markArray === 0 || baseArray === 0)
        return false;
    const mark = markAnchor(view, subtable + markArray, index);
    if (mark === 0)
        return false;
    const base = matrixAnchor(view, subtable + baseArray, baseIndex, markClass[0], classCount);
    if (base === 0)
        return false;
    return attachMark(ctx, mark, base, basePos);
}
function applyMarkLigature(ctx, subtable, index) {
    const view = ctx.view;
    const b = ctx.buffer;
    const coverageRel = view.getUint16(subtable + 4);
    if (coverageRel === 0)
        return false;
    const coverage = subtable + coverageRel;
    const ligPos = findMarkBase(ctx, true, coverage);
    if (ligPos < 0)
        return false;
    const ligIndex = coverageIndex(view, coverage, b.glyph[ligPos]);
    if (ligIndex < 0) {
        b.unsafeToConcatFromOutbuffer(ligPos, b.idx + 1);
        return false;
    }
    const classCount = view.getUint16(subtable + 6);
    const markArray = view.getUint16(subtable + 8);
    const ligArrayRel = view.getUint16(subtable + 10);
    if (markArray === 0 || ligArrayRel === 0)
        return false;
    const ligArray = subtable + ligArrayRel;
    if (ligIndex >= view.getUint16(ligArray))
        return false;
    const attachRel = view.getUint16(ligArray + 2 + ligIndex * 2);
    if (attachRel === 0)
        return false;
    const attach = ligArray + attachRel;
    const compCount = view.getUint16(attach);
    if (compCount === 0) {
        b.unsafeToConcatFromOutbuffer(ligPos, b.idx + 1);
        return false;
    }
    // A mark that belongs to a ligature component attaches to it, otherwise to the last one.
    const id = ligId(b.var1[ligPos]);
    const cur = b.var1[b.idx];
    const markComp = ligComp(cur);
    const comp = (id !== 0 && id === ligId(cur) && markComp > 0 ? Math.min(markComp, compCount) : compCount) - 1;
    const mark = markAnchor(view, subtable + markArray, index);
    if (mark === 0)
        return false;
    const base = matrixAnchor(view, attach, comp, markClass[0], classCount);
    if (base === 0)
        return false;
    return attachMark(ctx, mark, base, ligPos);
}
function applyMarkMark(ctx, subtable, index) {
    const view = ctx.view;
    const b = ctx.buffer;
    // Look back for the previous mark; the lookup's ignore flags do not apply to it.
    const iter = ctx.input;
    iter.resetFast(b.idx);
    iter.setMatch(MATCH_ANY, 0, 0);
    iter.lookupProps = (ctx.lookupProps & ~LOOKUP_IGNORE_FLAGS) >>> 0;
    const found = iter.prev();
    iter.lookupProps = ctx.lookupProps;
    if (!found) {
        b.unsafeToConcatFromOutbuffer(Math.max(iter.idx, 1) - 1, b.idx + 1);
        return false;
    }
    const mark2Pos = iter.idx;
    const mark2 = b.var1[mark2Pos];
    if ((mark2 & GPROPS_MARK) === 0) {
        b.unsafeToConcatFromOutbuffer(mark2Pos, b.idx + 1);
        return false;
    }
    const cur = b.var1[b.idx];
    const id1 = ligId(cur);
    const comp1 = ligComp(cur);
    const id2 = ligId(mark2);
    const comp2 = ligComp(mark2);
    // Both marks must belong to the same base or ligature component, or one is a ligature itself.
    const matches = id1 === id2
        ? id1 === 0 || comp1 === comp2
        : (id1 > 0 && comp1 === 0) || (id2 > 0 && comp2 === 0);
    if (!matches) {
        b.unsafeToConcatFromOutbuffer(mark2Pos, b.idx + 1);
        return false;
    }
    const coverageRel = view.getUint16(subtable + 4);
    if (coverageRel === 0)
        return false;
    const mark2Index = coverageIndex(view, subtable + coverageRel, b.glyph[mark2Pos]);
    if (mark2Index < 0)
        return false;
    const classCount = view.getUint16(subtable + 6);
    const mark1Array = view.getUint16(subtable + 8);
    const mark2Array = view.getUint16(subtable + 10);
    if (mark1Array === 0 || mark2Array === 0)
        return false;
    const mark1 = markAnchor(view, subtable + mark1Array, index);
    if (mark1 === 0)
        return false;
    const anchor2 = matrixAnchor(view, subtable + mark2Array, mark2Index, markClass[0], classCount);
    if (anchor2 === 0)
        return false;
    return attachMark(ctx, mark1, anchor2, mark2Pos);
}
/** Clears attachment state before GPOS runs (GPOS::position_start). */
export function positionStart(b) {
    b.attachChain.fill(0, 0, b.len);
    b.attachType.fill(0, 0, b.len);
}
/** Turns attachment chains into final offsets (GPOS::position_finish_offsets). */
export function positionFinishOffsets(b) {
    if ((b.scratchFlags & SCRATCH_HAS_GPOS_ATTACHMENT) === 0)
        return;
    const len = b.len;
    // Each glyph is resolved once: its chain is cleared before following it.
    if (isBackward(b.direction)) {
        for (let i = len; i > 0; i--)
            if (b.attachChain[i - 1] !== 0)
                propagateAttachmentOffsets(b, i - 1, MAX_ATTACH_DEPTH);
    }
    else {
        for (let i = 0; i < len; i++)
            if (b.attachChain[i] !== 0)
                propagateAttachmentOffsets(b, i, MAX_ATTACH_DEPTH);
    }
}
const MAX_ATTACH_DEPTH = 64;
function propagateAttachmentOffsets(b, i, depth) {
    // Adjusts the offset of glyph i by its parent's, after resolving the parent first.
    const chain = b.attachChain[i];
    const type = b.attachType[i];
    if (chain === 0)
        return;
    b.attachChain[i] = 0;
    const j = i + chain;
    if (j < 0 || j >= b.len)
        return;
    if (depth === 0)
        return;
    if (b.attachChain[j] !== 0)
        propagateAttachmentOffsets(b, j, depth - 1);
    const direction = b.direction;
    const horizontal = isHorizontal(direction);
    if (type === ATTACH_TYPE_CURSIVE) {
        if (horizontal)
            b.yOffset[i] = b.yOffset[i] + b.yOffset[j];
        else
            b.xOffset[i] = b.xOffset[i] + b.xOffset[j];
        return;
    }
    if (type !== ATTACH_TYPE_MARK)
        return;
    // The cross offset of the base was added at attach time; only the main axis is left.
    if (horizontal)
        b.xOffset[i] = b.xOffset[i] + b.xOffset[j];
    else
        b.yOffset[i] = b.yOffset[i] + b.yOffset[j];
    // Undo the advances between the mark and its base.
    const backward = isBackward(direction);
    let start = Math.min(i, j);
    let end = Math.max(i, j);
    let sign = j < i ? -1 : 1;
    if (backward) {
        start++;
        end++;
        sign = -sign;
    }
    let x = 0;
    let y = 0;
    for (let k = start; k < end; k++) {
        x += b.xAdvance[k];
        y += b.yAdvance[k];
    }
    b.xOffset[i] = b.xOffset[i] + sign * x;
    b.yOffset[i] = b.yOffset[i] + sign * y;
}
