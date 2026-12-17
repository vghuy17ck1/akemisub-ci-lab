// Shaping buffer as struct-of-arrays. Ported from HarfRust harfrust/src/buffer.rs and the
// GlyphInfo helpers in ot/layout.rs (e55117d), which follow HarfBuzz hb-buffer.cc.
import { GC_FORMAT, GC_NON_SPACING_MARK, generalCategory, isDefaultIgnorable, isMarkCategory, modifiedCombiningClass, } from '../unicode/unicode.js';
import { SetDigest } from './set-digest.js';
export const DIRECTION_INVALID = 0;
export const DIRECTION_LTR = 4;
export const DIRECTION_RTL = 5;
export const DIRECTION_TTB = 6;
export const DIRECTION_BTT = 7;
export function isHorizontal(d) {
    return d === DIRECTION_LTR || d === DIRECTION_RTL;
}
export function isVertical(d) {
    return d === DIRECTION_TTB || d === DIRECTION_BTT;
}
export function isForward(d) {
    return d === DIRECTION_LTR || d === DIRECTION_TTB;
}
export function isBackward(d) {
    return d === DIRECTION_RTL || d === DIRECTION_BTT;
}
export function reverseDirection(d) {
    return d === DIRECTION_INVALID ? d : (d ^ 1);
}
/** Buffer flags (hb_buffer_flags_t). */
export const BUFFER_BOT = 0x1;
export const BUFFER_EOT = 0x2;
export const BUFFER_PRESERVE_DEFAULT_IGNORABLES = 0x4;
export const BUFFER_REMOVE_DEFAULT_IGNORABLES = 0x8;
export const BUFFER_DO_NOT_INSERT_DOTTED_CIRCLE = 0x10;
export const BUFFER_PRODUCE_UNSAFE_TO_CONCAT = 0x40;
export const BUFFER_PRODUCE_SAFE_TO_INSERT_TATWEEL = 0x80;
/** Glyph flags kept in the low mask bits. */
export const GLYPH_FLAG_UNSAFE_TO_BREAK = 0x1;
export const GLYPH_FLAG_UNSAFE_TO_CONCAT = 0x2;
export const GLYPH_FLAG_SAFE_TO_INSERT_TATWEEL = 0x4;
export const GLYPH_FLAG_DEFINED = 0x7;
/** Cluster levels (hb_buffer_cluster_level_t). */
export const CLUSTER_MONOTONE_GRAPHEMES = 0;
export const CLUSTER_MONOTONE_CHARACTERS = 1;
export const CLUSTER_CHARACTERS = 2;
export const CLUSTER_GRAPHEMES = 3;
export const SCRATCH_HAS_FRACTION_SLASH = 0x01;
export const SCRATCH_HAS_DEFAULT_IGNORABLES = 0x02;
export const SCRATCH_HAS_SPACE_FALLBACK = 0x04;
export const SCRATCH_HAS_GPOS_ATTACHMENT = 0x08;
export const SCRATCH_HAS_CGJ = 0x10;
export const SCRATCH_HAS_BROKEN_SYLLABLE = 0x20;
export const SCRATCH_HAS_VARIATION_SELECTOR_FALLBACK = 0x40;
export const SCRATCH_HAS_CONTINUATIONS = 0x80;
export const SCRATCH_AAT_HAS_DELETED = 0x100;
// Unicode props: low 16 bits of var2.
export const UPROPS_GC = 0x001f;
export const UPROPS_IGNORABLE = 0x0020;
export const UPROPS_HIDDEN = 0x0040;
export const UPROPS_CONTINUATION = 0x0080;
export const UPROPS_CF_ZWJ = 0x0100;
export const UPROPS_CF_ZWNJ = 0x0200;
export const UPROPS_CF_VS = 0x0400;
export const UPROPS_CF_AAT_DELETED = 0x0800;
// Glyph props: low 16 bits of var1. The class bits match the lookup flag ignore bits.
export const GPROPS_BASE = 0x02;
export const GPROPS_LIGATURE = 0x04;
export const GPROPS_MARK = 0x08;
export const GPROPS_SUBSTITUTED = 0x10;
export const GPROPS_LIGATED = 0x20;
export const GPROPS_MULTIPLIED = 0x40;
export const GPROPS_PRESERVE = 0x70;
// Lig props: bits 16-23 of var1. Syllable: bits 24-31.
const LIG_SHIFT = 16;
const IS_LIG_BASE = 0x10 << LIG_SHIFT;
export const ATTACH_TYPE_MARK = 1;
export const ATTACH_TYPE_CURSIVE = 2;
export function ligId(v1) {
    return (v1 >>> 21) & 7;
}
export function ligComp(v1) {
    return v1 & IS_LIG_BASE ? 0 : (v1 >>> LIG_SHIFT) & 0x0f;
}
export function ligNumComps(v1) {
    return v1 & GPROPS_LIGATURE && v1 & IS_LIG_BASE ? (v1 >>> LIG_SHIFT) & 0x0f : 1;
}
export function ligNumCompsInLigation(v1) {
    return v1 & GPROPS_MULTIPLIED && ligComp(v1) !== 0 ? 0 : ligNumComps(v1);
}
export function withLigProps(v1, props) {
    return ((v1 & 0xff00ffff) | ((props & 0xff) << LIG_SHIFT)) >>> 0;
}
export function ligPropsForLigature(id, numComps) {
    return (id << 5) | 0x10 | (numComps & 0x0f);
}
export function ligPropsForMark(id, comp) {
    return (id << 5) | (comp & 0x0f);
}
export function isUnicodeMark(v2) {
    return isMarkCategory(v2 & UPROPS_GC);
}
export function modifiedCcc(v2) {
    return isUnicodeMark(v2) ? (v2 >>> 8) & 0xff : 0;
}
export function isDefaultIgnorableInfo(v1, v2) {
    return (v2 & UPROPS_IGNORABLE) !== 0 && (v1 & GPROPS_SUBSTITUTED) === 0;
}
export function isZwnj(v2) {
    return (v2 & UPROPS_GC) === GC_FORMAT && (v2 & UPROPS_CF_ZWNJ) !== 0;
}
export function isZwj(v2) {
    return (v2 & UPROPS_GC) === GC_FORMAT && (v2 & UPROPS_CF_ZWJ) !== 0;
}
export function isAatDeleted(v2) {
    return (v2 & UPROPS_GC) === GC_FORMAT && (v2 & UPROPS_CF_AAT_DELETED) !== 0;
}
/** Unicode props marking a glyph that AAT morx deleted. */
export function withAatDeleted(v2) {
    // Setting the category clears the top byte, as _hb_glyph_info_set_general_category.
    const props = GC_FORMAT | (v2 & 0xff & ~UPROPS_GC) | UPROPS_CF_AAT_DELETED | UPROPS_HIDDEN;
    return ((v2 & 0xffff0000) | props) >>> 0;
}
export function isVariationSelectorInfo(v2) {
    return (v2 & UPROPS_GC) === GC_FORMAT && (v2 & UPROPS_CF_VS) !== 0;
}
const MAX_LEN_FACTOR = 256;
const MAX_LEN_MIN = 65536;
const MAX_LEN_DEFAULT = 0x3fffffff;
const CONTEXT_LENGTH = 5;
const MAX_OPS_FACTOR = 4096;
const MAX_OPS_MIN = 65536;
const MAX_OPS_DEFAULT = 0x1fffffff;
export class Buffer {
    flags = 0;
    clusterLevel = CLUSTER_MONOTONE_GRAPHEMES;
    /** Glyph that replaces default ignorables, or -1 for the space glyph. */
    invisible = -1;
    /** Glyph for variation selectors the font does not map, or -1. */
    notFoundVariationSelector = -1;
    direction = DIRECTION_INVALID;
    /** ISO 15924 tag, 0 when unset. */
    script = 0;
    /** BCP 47 language, lowercase. Empty when unset. */
    language = '';
    successful = true;
    haveOutput = false;
    haveSeparateOutput = false;
    havePositions = false;
    idx = 0;
    len = 0;
    outLen = 0;
    serial = 0;
    scratchFlags = 0;
    maxLen = MAX_LEN_DEFAULT;
    maxOps = MAX_OPS_DEFAULT;
    /** Up to five code points before the text, nearest first. */
    preContext = new Uint32Array(CONTEXT_LENGTH);
    preContextLength = 0;
    /** Up to five code points after the text. */
    postContext = new Uint32Array(CONTEXT_LENGTH);
    postContextLength = 0;
    digest = new SetDigest();
    glyph;
    mask;
    cluster;
    var1;
    var2;
    // Output side: the same arrays as above until output outgrows input (haveSeparateOutput).
    oglyph;
    omask;
    ocluster;
    ovar1;
    ovar2;
    aglyph;
    amask;
    acluster;
    avar1;
    avar2;
    xAdvance;
    yAdvance;
    xOffset;
    yOffset;
    attachChain;
    attachType;
    capacity;
    constructor(capacity = 64) {
        this.capacity = capacity;
        this.glyph = this.oglyph = new Uint32Array(capacity);
        this.mask = this.omask = new Uint32Array(capacity);
        this.cluster = this.ocluster = new Uint32Array(capacity);
        this.var1 = this.ovar1 = new Uint32Array(capacity);
        this.var2 = this.ovar2 = new Uint32Array(capacity);
        this.aglyph = new Uint32Array(capacity);
        this.amask = new Uint32Array(capacity);
        this.acluster = new Uint32Array(capacity);
        this.avar1 = new Uint32Array(capacity);
        this.avar2 = new Uint32Array(capacity);
        this.xAdvance = new Int32Array(capacity);
        this.yAdvance = new Int32Array(capacity);
        this.xOffset = new Int32Array(capacity);
        this.yOffset = new Int32Array(capacity);
        this.attachChain = new Int16Array(capacity);
        this.attachType = new Uint8Array(capacity);
    }
    /** Empties the buffer and resets segment properties, keeping its storage. */
    clear() {
        this.direction = DIRECTION_INVALID;
        this.script = 0;
        this.language = '';
        this.successful = true;
        this.haveOutput = false;
        this.havePositions = false;
        this.idx = 0;
        this.len = 0;
        this.outLen = 0;
        this.setSeparateOutput(false);
        this.preContextLength = 0;
        this.postContextLength = 0;
        this.serial = 0;
        this.scratchFlags = 0;
        this.maxLen = MAX_LEN_DEFAULT;
        this.maxOps = MAX_OPS_DEFAULT;
    }
    /** `clear` plus flags, cluster level and replacement glyphs. */
    reset() {
        this.clear();
        this.flags = 0;
        this.clusterLevel = CLUSTER_MONOTONE_GRAPHEMES;
        this.invisible = -1;
        this.notFoundVariationSelector = -1;
    }
    /** Appends one code point with its cluster value. */
    add(codepoint, cluster) {
        if (!this.ensure(this.len + 1))
            return;
        const i = this.len++;
        this.glyph[i] = codepoint;
        this.mask[i] = 0;
        this.cluster[i] = cluster;
        this.var1[i] = 0;
        this.var2[i] = 0;
    }
    /**
     * hb_buffer_add_utf32 on text[start, end): appends text[offset, offset + length) with
     * clusters counted from `start`, and keeps up to five code points on each side as context.
     * Surrogates and code points above U+10FFFF become U+FFFD.
     */
    addCodepoints(text, start, end, offset, length) {
        if (this.len === 0 && offset > start) {
            this.preContextLength = 0;
            for (let i = offset - 1; i >= start && this.preContextLength < CONTEXT_LENGTH; i--)
                this.preContext[this.preContextLength++] = validCodepoint(text[i]);
        }
        const itemEnd = offset + length;
        for (let i = offset; i < itemEnd; i++)
            this.add(validCodepoint(text[i]), i - start);
        this.postContextLength = 0;
        for (let i = itemEnd; i < end && this.postContextLength < CONTEXT_LENGTH; i++)
            this.postContext[this.postContextLength++] = validCodepoint(text[i]);
    }
    /** Appends text with UTF-16 indices as clusters. Lone surrogates become U+FFFD. */
    addText(text) {
        for (let i = 0; i < text.length;) {
            const cp = text.codePointAt(i);
            const size = cp > 0xffff ? 2 : 1;
            this.add(cp >= 0xd800 && cp <= 0xdfff ? 0xfffd : cp, i);
            i += size;
        }
    }
    ensure(size) {
        if (size <= this.capacity)
            return true;
        if (size > this.maxLen) {
            this.successful = false;
            return false;
        }
        let capacity = this.capacity;
        while (capacity < size)
            capacity *= 2;
        const separate = this.haveSeparateOutput;
        this.glyph = growU32(this.glyph, capacity);
        this.mask = growU32(this.mask, capacity);
        this.cluster = growU32(this.cluster, capacity);
        this.var1 = growU32(this.var1, capacity);
        this.var2 = growU32(this.var2, capacity);
        this.aglyph = growU32(this.aglyph, capacity);
        this.amask = growU32(this.amask, capacity);
        this.acluster = growU32(this.acluster, capacity);
        this.avar1 = growU32(this.avar1, capacity);
        this.avar2 = growU32(this.avar2, capacity);
        this.xAdvance = growI32(this.xAdvance, capacity);
        this.yAdvance = growI32(this.yAdvance, capacity);
        this.xOffset = growI32(this.xOffset, capacity);
        this.yOffset = growI32(this.yOffset, capacity);
        const chain = new Int16Array(capacity);
        chain.set(this.attachChain);
        this.attachChain = chain;
        const type = new Uint8Array(capacity);
        type.set(this.attachType);
        this.attachType = type;
        this.capacity = capacity;
        this.setSeparateOutput(separate);
        return true;
    }
    setSeparateOutput(separate) {
        this.haveSeparateOutput = separate;
        this.oglyph = separate ? this.aglyph : this.glyph;
        this.omask = separate ? this.amask : this.mask;
        this.ocluster = separate ? this.acluster : this.cluster;
        this.ovar1 = separate ? this.avar1 : this.var1;
        this.ovar2 = separate ? this.avar2 : this.var2;
    }
    chargeOps(count) {
        this.maxOps -= count;
        if (this.maxOps < 0) {
            this.successful = false;
            return false;
        }
        return true;
    }
    enter() {
        this.serial = 0;
        this.scratchFlags = 0;
        this.maxLen = Math.max(this.len * MAX_LEN_FACTOR, MAX_LEN_MIN);
        this.maxOps = Math.max(this.len * MAX_OPS_FACTOR, MAX_OPS_MIN);
    }
    leave() {
        this.maxLen = MAX_LEN_DEFAULT;
        this.maxOps = MAX_OPS_DEFAULT;
        this.serial = 0;
    }
    backtrackLen() {
        return this.haveOutput ? this.outLen : this.idx;
    }
    lookaheadLen() {
        return this.len - this.idx;
    }
    allocateLigId() {
        for (;;) {
            this.serial = (this.serial + 1) & 0xff;
            if (this.serial === 0)
                this.serial = 1;
            const id = this.serial & 7;
            if (id !== 0)
                return id;
        }
    }
    // Unicode props.
    initUnicodeProps(i) {
        this.var2[i] = this.unicodePropsFor(this.glyph[i]);
    }
    initOutUnicodeProps(i) {
        this.ovar2[i] = this.unicodePropsFor(this.oglyph[i]);
    }
    unicodePropsFor(u) {
        const gc = generalCategory(u);
        let props = gc;
        if (u >= 0x80) {
            if (isDefaultIgnorable(u)) {
                props |= UPROPS_IGNORABLE;
                this.scratchFlags |= SCRATCH_HAS_DEFAULT_IGNORABLES;
                if (u === 0x200c)
                    props |= UPROPS_CF_ZWNJ;
                else if (u === 0x200d)
                    props |= UPROPS_CF_ZWJ;
                else if ((u >= 0x180b && u <= 0x180d) || u === 0x180f)
                    props |= UPROPS_HIDDEN;
                else if (u >= 0xe0020 && u <= 0xe007f)
                    props |= UPROPS_HIDDEN;
                else if (u === 0x034f) {
                    props |= UPROPS_HIDDEN;
                    this.scratchFlags |= SCRATCH_HAS_CGJ;
                }
            }
            if (isMarkCategory(gc)) {
                this.scratchFlags |= SCRATCH_HAS_CONTINUATIONS;
                props |= UPROPS_CONTINUATION;
                props |= modifiedCombiningClass(u) << 8;
            }
        }
        return props;
    }
    setContinuation(i) {
        this.scratchFlags |= SCRATCH_HAS_CONTINUATIONS;
        this.var2[i] = this.var2[i] | UPROPS_CONTINUATION;
    }
    /** Sets the general category and clears the high props byte. */
    setGeneralCategory(i, gc) {
        const v = this.var2[i];
        this.var2[i] = (v & 0xffff0000) | gc | (v & 0xff & ~UPROPS_GC);
    }
    setModifiedCcc(i, value) {
        const v = this.var2[i];
        if (!isUnicodeMark(v))
            return;
        this.var2[i] = (v & 0xffff00ff) | (value << 8);
    }
    setVariationSelector(i, customize) {
        if (customize) {
            this.setGeneralCategory(i, GC_FORMAT);
            this.var2[i] = this.var2[i] | UPROPS_CF_VS;
        }
        else {
            this.setGeneralCategory(i, GC_NON_SPACING_MARK);
        }
    }
    // Reordering.
    reverse() {
        this.reverseRange(0, this.len);
    }
    reverseRange(start, end) {
        for (let i = start, j = end - 1; i < j; i++, j--)
            this.swap(i, j);
    }
    swapOut(i, j) {
        let t = this.oglyph[i];
        this.oglyph[i] = this.oglyph[j];
        this.oglyph[j] = t;
        t = this.omask[i];
        this.omask[i] = this.omask[j];
        this.omask[j] = t;
        t = this.ocluster[i];
        this.ocluster[i] = this.ocluster[j];
        this.ocluster[j] = t;
        t = this.ovar1[i];
        this.ovar1[i] = this.ovar1[j];
        this.ovar1[j] = t;
        t = this.ovar2[i];
        this.ovar2[i] = this.ovar2[j];
        this.ovar2[j] = t;
    }
    swap(i, j) {
        let t = this.glyph[i];
        this.glyph[i] = this.glyph[j];
        this.glyph[j] = t;
        t = this.mask[i];
        this.mask[i] = this.mask[j];
        this.mask[j] = t;
        t = this.cluster[i];
        this.cluster[i] = this.cluster[j];
        this.cluster[j] = t;
        t = this.var1[i];
        this.var1[i] = this.var1[j];
        this.var1[j] = t;
        t = this.var2[i];
        this.var2[i] = this.var2[j];
        this.var2[j] = t;
        if (!this.havePositions)
            return;
        t = this.xAdvance[i];
        this.xAdvance[i] = this.xAdvance[j];
        this.xAdvance[j] = t;
        t = this.yAdvance[i];
        this.yAdvance[i] = this.yAdvance[j];
        this.yAdvance[j] = t;
        t = this.xOffset[i];
        this.xOffset[i] = this.xOffset[j];
        this.xOffset[j] = t;
        t = this.yOffset[i];
        this.yOffset[i] = this.yOffset[j];
        this.yOffset[j] = t;
        t = this.attachChain[i];
        this.attachChain[i] = this.attachChain[j];
        this.attachChain[j] = t;
        t = this.attachType[i];
        this.attachType[i] = this.attachType[j];
        this.attachType[j] = t;
    }
    /** Moves glyph `start` to `end - 1`, shifting the glyphs between back by one. */
    rotateLeft(start, end) {
        if (end - start < 2)
            return;
        const last = end - 1;
        const g = this.glyph[start];
        const m = this.mask[start];
        const c = this.cluster[start];
        const v1 = this.var1[start];
        const v2 = this.var2[start];
        this.glyph.copyWithin(start, start + 1, end);
        this.mask.copyWithin(start, start + 1, end);
        this.cluster.copyWithin(start, start + 1, end);
        this.var1.copyWithin(start, start + 1, end);
        this.var2.copyWithin(start, start + 1, end);
        this.glyph[last] = g;
        this.mask[last] = m;
        this.cluster[last] = c;
        this.var1[last] = v1;
        this.var2[last] = v2;
    }
    /** Moves glyph `end - 1` to `start`, shifting the glyphs between forward by one. */
    rotateRight(start, end) {
        if (end - start < 2)
            return;
        const last = end - 1;
        const g = this.glyph[last];
        const m = this.mask[last];
        const c = this.cluster[last];
        const v1 = this.var1[last];
        const v2 = this.var2[last];
        this.glyph.copyWithin(start + 1, start, last);
        this.mask.copyWithin(start + 1, start, last);
        this.cluster.copyWithin(start + 1, start, last);
        this.var1.copyWithin(start + 1, start, last);
        this.var2.copyWithin(start + 1, start, last);
        this.glyph[start] = g;
        this.mask[start] = m;
        this.cluster[start] = c;
        this.var1[start] = v1;
        this.var2[start] = v2;
    }
    /** Reverses the order of grapheme groups, keeping each group's internal order. */
    reverseGraphemes() {
        if (this.len === 0)
            return;
        const merge = this.clusterLevel === CLUSTER_MONOTONE_CHARACTERS;
        let start = 0;
        let i = 1;
        for (; i < this.len; i++) {
            if ((this.var2[i] & UPROPS_CONTINUATION) === 0) {
                if (merge)
                    this.mergeClusters(start, i);
                this.reverseRange(start, i);
                start = i;
            }
        }
        if (merge)
            this.mergeClusters(start, i);
        this.reverseRange(start, i);
        this.reverse();
    }
    /** Insertion sort of [start, end) by modified combining class, merging moved clusters. */
    sortByCombiningClass(start, end) {
        for (let i = start + 1; i < end; i++) {
            const cc = modifiedCcc(this.var2[i]);
            let j = i;
            while (j > start && modifiedCcc(this.var2[j - 1]) > cc)
                j--;
            if (i === j)
                continue;
            this.mergeClusters(j, i + 1);
            const g = this.glyph[i];
            const m = this.mask[i];
            const c = this.cluster[i];
            const v1 = this.var1[i];
            const v2 = this.var2[i];
            this.glyph.copyWithin(j + 1, j, i);
            this.mask.copyWithin(j + 1, j, i);
            this.cluster.copyWithin(j + 1, j, i);
            this.var1.copyWithin(j + 1, j, i);
            this.var2.copyWithin(j + 1, j, i);
            this.glyph[j] = g;
            this.mask[j] = m;
            this.cluster[j] = c;
            this.var1[j] = v1;
            this.var2[j] = v2;
        }
    }
    // Output handling.
    clearOutput() {
        this.haveOutput = true;
        this.havePositions = false;
        this.idx = 0;
        this.outLen = 0;
        this.setSeparateOutput(false);
    }
    clearPositions() {
        this.haveOutput = false;
        this.havePositions = true;
        this.outLen = 0;
        this.setSeparateOutput(false);
        const n = this.len;
        this.xAdvance.fill(0, 0, n);
        this.yAdvance.fill(0, 0, n);
        this.xOffset.fill(0, 0, n);
        this.yOffset.fill(0, 0, n);
        this.attachChain.fill(0, 0, n);
        this.attachType.fill(0, 0, n);
    }
    sync() {
        if (!this.successful) {
            this.haveOutput = false;
            this.outLen = 0;
            this.idx = 0;
            this.setSeparateOutput(false);
            return false;
        }
        this.nextGlyphs(this.len - this.idx);
        if (this.haveSeparateOutput) {
            let t = this.glyph;
            this.glyph = this.aglyph;
            this.aglyph = t;
            t = this.mask;
            this.mask = this.amask;
            this.amask = t;
            t = this.cluster;
            this.cluster = this.acluster;
            this.acluster = t;
            t = this.var1;
            this.var1 = this.avar1;
            this.avar1 = t;
            t = this.var2;
            this.var2 = this.avar2;
            this.avar2 = t;
        }
        this.setSeparateOutput(false);
        this.len = this.outLen;
        this.haveOutput = false;
        this.outLen = 0;
        this.idx = 0;
        return true;
    }
    makeRoomFor(numIn, numOut) {
        if (!this.ensure(this.outLen + numOut))
            return false;
        if (!this.haveSeparateOutput && this.outLen + numOut > this.idx + numIn) {
            this.setSeparateOutput(true);
            const n = this.outLen;
            this.oglyph.set(this.glyph.subarray(0, n));
            this.omask.set(this.mask.subarray(0, n));
            this.ocluster.set(this.cluster.subarray(0, n));
            this.ovar1.set(this.var1.subarray(0, n));
            this.ovar2.set(this.var2.subarray(0, n));
        }
        return true;
    }
    copyToOut(src, dst) {
        this.oglyph[dst] = this.glyph[src];
        this.omask[dst] = this.mask[src];
        this.ocluster[dst] = this.cluster[src];
        this.ovar1[dst] = this.var1[src];
        this.ovar2[dst] = this.var2[src];
    }
    copyOutToOut(src, dst) {
        this.oglyph[dst] = this.oglyph[src];
        this.omask[dst] = this.omask[src];
        this.ocluster[dst] = this.ocluster[src];
        this.ovar1[dst] = this.ovar1[src];
        this.ovar2[dst] = this.ovar2[src];
    }
    nextGlyph() {
        if (this.haveOutput) {
            if (this.haveSeparateOutput || this.outLen !== this.idx) {
                if (!this.ensure(this.outLen + 1))
                    return;
                this.copyToOut(this.idx, this.outLen);
            }
            this.outLen++;
        }
        this.idx++;
    }
    nextGlyphs(n) {
        if (this.haveOutput) {
            if (this.haveSeparateOutput || this.outLen !== this.idx) {
                if (!this.ensure(this.outLen + n))
                    return;
                // Forward copy: the destination never runs ahead of the source.
                for (let k = 0; k < n; k++)
                    this.copyToOut(this.idx + k, this.outLen + k);
            }
            this.outLen += n;
        }
        this.idx += n;
    }
    /** Copies the current glyph to the output without consuming it. */
    copyGlyph() {
        if (!this.makeRoomFor(0, 1))
            return;
        this.copyToOut(this.idx, this.outLen);
        this.outLen++;
    }
    skipGlyph() {
        this.idx++;
    }
    /** Replaces the current glyph with `glyph`, keeping its other properties. */
    replaceGlyph(glyph) {
        if (this.haveSeparateOutput || this.outLen !== this.idx) {
            if (!this.makeRoomFor(1, 1))
                return;
            this.copyToOut(this.idx, this.outLen);
        }
        this.oglyph[this.outLen] = glyph;
        this.idx++;
        this.outLen++;
    }
    /** Replaces `numIn` input glyphs with `numOut` glyphs that keep the first one's properties. */
    replaceGlyphs(numIn, numOut, glyphs) {
        if (!this.makeRoomFor(numIn, numOut))
            return;
        this.mergeClusters(this.idx, this.idx + numIn);
        const i = this.idx;
        // Read first: the output can share storage with the input.
        const mask = this.mask[i];
        const cluster = this.cluster[i];
        const var1 = this.var1[i];
        const var2 = this.var2[i];
        for (let k = 0; k < numOut; k++) {
            const o = this.outLen + k;
            this.oglyph[o] = glyphs[k];
            this.omask[o] = mask;
            this.ocluster[o] = cluster;
            this.ovar1[o] = var1;
            this.ovar2[o] = var2;
        }
        this.idx += numIn;
        this.outLen += numOut;
    }
    /** Replaces the next two input glyphs with one that keeps the first one's properties. */
    replaceTwoWithOne(glyph) {
        if (!this.makeRoomFor(2, 1))
            return;
        this.mergeClusters(this.idx, this.idx + 2);
        this.copyToOut(this.idx, this.outLen);
        this.oglyph[this.outLen] = glyph;
        this.idx += 2;
        this.outLen++;
    }
    /** Emits `glyph` with the current glyph's properties without consuming input. */
    outputGlyph(glyph) {
        if (!this.makeRoomFor(0, 1))
            return;
        if (this.idx === this.len && this.outLen === 0)
            return;
        if (this.idx < this.len)
            this.copyToOut(this.idx, this.outLen);
        else
            this.copyOutToOut(this.outLen - 1, this.outLen);
        this.oglyph[this.outLen] = glyph;
        this.outLen++;
    }
    /** Emits a new glyph; the caller fills in var2 through `initOutUnicodeProps`. */
    outputInfo(glyph, mask, cluster) {
        if (!this.makeRoomFor(0, 1))
            return;
        const o = this.outLen++;
        this.oglyph[o] = glyph;
        this.omask[o] = mask;
        this.ocluster[o] = cluster;
        this.ovar1[o] = 0;
        this.ovar2[o] = 0;
    }
    moveTo(i) {
        if (!this.haveOutput) {
            this.idx = i;
            return true;
        }
        if (!this.successful)
            return false;
        if (this.outLen < i) {
            const count = i - this.outLen;
            if (!this.makeRoomFor(count, count))
                return false;
            if (!this.chargeOps(count))
                return false;
            for (let k = 0; k < count; k++)
                this.copyToOut(this.idx + k, this.outLen + k);
            this.idx += count;
            this.outLen += count;
        }
        else if (this.outLen > i) {
            const count = this.outLen - i;
            if (this.idx < count && !this.shiftForward(count - this.idx))
                return false;
            if (!this.chargeOps(count))
                return false;
            this.idx -= count;
            this.outLen -= count;
            for (let k = count - 1; k >= 0; k--) {
                const s = this.outLen + k;
                const d = this.idx + k;
                this.glyph[d] = this.oglyph[s];
                this.mask[d] = this.omask[s];
                this.cluster[d] = this.ocluster[s];
                this.var1[d] = this.ovar1[s];
                this.var2[d] = this.ovar2[s];
            }
        }
        return true;
    }
    shiftForward(count) {
        if (!this.ensure(this.len + count))
            return false;
        if (!this.chargeOps(this.len - this.idx))
            return false;
        const from = this.idx;
        const to = this.len;
        this.glyph.copyWithin(from + count, from, to);
        this.mask.copyWithin(from + count, from, to);
        this.cluster.copyWithin(from + count, from, to);
        this.var1.copyWithin(from + count, from, to);
        this.var2.copyWithin(from + count, from, to);
        if (this.idx + count > this.len) {
            const a = this.len;
            const b = this.idx + count;
            this.glyph.fill(0, a, b);
            this.mask.fill(0, a, b);
            this.cluster.fill(0, a, b);
            this.var1.fill(0, a, b);
            this.var2.fill(0, a, b);
        }
        this.len += count;
        this.idx += count;
        return true;
    }
    // Masks and clusters.
    setMasks(value, mask, clusterStart, clusterEnd) {
        if (mask === 0 || this.maxOps < 0)
            return;
        if (!this.chargeOps(this.len))
            return;
        const notMask = ~mask;
        const v = value & mask;
        const all = clusterStart === 0 && clusterEnd === 0xffffffff;
        for (let i = 0; i < this.len; i++) {
            const c = this.cluster[i];
            if (all || (clusterStart <= c && c < clusterEnd))
                this.mask[i] = (this.mask[i] & notMask) | v;
        }
    }
    isMonotone() {
        return (this.clusterLevel === CLUSTER_MONOTONE_GRAPHEMES ||
            this.clusterLevel === CLUSTER_MONOTONE_CHARACTERS);
    }
    isGraphemes() {
        return (this.clusterLevel === CLUSTER_MONOTONE_GRAPHEMES || this.clusterLevel === CLUSTER_GRAPHEMES);
    }
    mergeClusters(start, end) {
        if (end - start < 2)
            return;
        if (!this.isMonotone()) {
            this.unsafeToBreak(start, end);
            return;
        }
        this.mergeClustersImpl(start, end);
    }
    mergeGraphemeClusters(start, end) {
        if (end - start < 2)
            return;
        if (!this.isGraphemes()) {
            this.unsafeToBreak(start, end);
            return;
        }
        this.mergeClustersImpl(start, end);
    }
    mergeClustersImpl(start, end) {
        if (!this.chargeOps(end - start))
            return;
        const cl = this.cluster;
        let cluster = cl[start];
        for (let i = start + 1; i < end; i++)
            cluster = Math.min(cluster, cl[i]);
        const chargedStart = start;
        const chargedEnd = end;
        // Extend to the end and start of the neighbouring clusters.
        if (cluster !== cl[end - 1])
            while (end < this.len && cl[end - 1] === cl[end])
                end++;
        if (cluster !== cl[start])
            while (this.idx < start && cl[start - 1] === cl[start])
                start--;
        // If we hit the start of the input, continue into the output.
        let i = this.outLen;
        const startCluster = cl[start];
        if (this.idx === start && startCluster !== cluster) {
            while (i !== 0 && this.ocluster[i - 1] === startCluster) {
                this.setOutCluster(i - 1, cluster, 0);
                i--;
            }
        }
        this.chargeOps(chargedStart - start + end - chargedEnd + this.outLen - i);
        for (let k = start; k < end; k++)
            this.setCluster(k, cluster, 0);
    }
    mergeOutClusters(start, end) {
        if (end - start < 2 || !this.isMonotone())
            return;
        this.mergeOutClustersImpl(start, end);
    }
    mergeOutGraphemeClusters(start, end) {
        if (end - start < 2 || !this.isGraphemes())
            return;
        this.mergeOutClustersImpl(start, end);
    }
    mergeOutClustersImpl(start, end) {
        if (!this.chargeOps(end - start))
            return;
        const cl = this.ocluster;
        let cluster = cl[start];
        for (let i = start + 1; i < end; i++)
            cluster = Math.min(cluster, cl[i]);
        if (cluster !== cl[start])
            while (start !== 0 && cl[start - 1] === cl[start])
                start--;
        if (cluster !== cl[end - 1])
            while (end < this.outLen && cl[end - 1] === cl[end])
                end++;
        const endCluster = cl[end - 1];
        if (end === this.outLen && endCluster !== cluster) {
            for (let i = this.idx; i < this.len && this.cluster[i] === endCluster; i++)
                this.setCluster(i, cluster, 0);
        }
        for (let k = start; k < end; k++)
            this.setOutCluster(k, cluster, 0);
    }
    setCluster(i, cluster, mask) {
        if (this.cluster[i] !== cluster)
            this.mask[i] = (this.mask[i] & ~GLYPH_FLAG_DEFINED) | (mask & GLYPH_FLAG_DEFINED);
        this.cluster[i] = cluster;
    }
    setOutCluster(i, cluster, mask) {
        if (this.ocluster[i] !== cluster)
            this.omask[i] =
                (this.omask[i] & ~GLYPH_FLAG_DEFINED) | (mask & GLYPH_FLAG_DEFINED);
        this.ocluster[i] = cluster;
    }
    /** Drops the current glyph, merging its cluster into a neighbour. */
    deleteGlyph() {
        const cluster = this.cluster[this.idx];
        const mask = this.mask[this.idx];
        const sameAsNext = this.idx + 1 < this.len && this.cluster[this.idx + 1] === cluster;
        const sameAsPrev = this.outLen !== 0 && this.ocluster[this.outLen - 1] === cluster;
        if (!sameAsNext && !sameAsPrev) {
            if (this.outLen !== 0) {
                // Merge cluster backward.
                const old = this.ocluster[this.outLen - 1];
                if (cluster < old && this.maxOps >= 0) {
                    let i = this.outLen;
                    for (; i !== 0 && this.ocluster[i - 1] === old; i--)
                        this.setOutCluster(i - 1, cluster, mask);
                    this.chargeOps(this.outLen - i);
                }
            }
            else if (this.idx + 1 < this.len) {
                // Merge cluster forward.
                this.mergeClusters(this.idx, this.idx + 2);
            }
        }
        this.skipGlyph();
    }
    /** Removes default ignorables in place (after positioning). */
    deleteDefaultIgnorables() {
        this.deleteInPlace(false);
    }
    /** Removes glyphs AAT morx deleted, in place (hb_aat_layout_remove_deleted_glyphs). */
    deleteAatDeleted() {
        this.deleteInPlace(true);
    }
    deleteInPlace(aatDeleted) {
        let j = 0;
        for (let i = 0; i < this.len; i++) {
            const v2 = this.var2[i];
            if (aatDeleted ? isAatDeleted(v2) : isDefaultIgnorableInfo(this.var1[i], v2)) {
                const cluster = this.cluster[i];
                if (i + 1 < this.len && this.cluster[i + 1] === cluster)
                    continue;
                if (j !== 0) {
                    const old = this.cluster[j - 1];
                    if (cluster < old && this.maxOps >= 0) {
                        const mask = this.mask[i];
                        for (let k = j; k !== 0 && this.cluster[k - 1] === old; k--) {
                            this.setCluster(k - 1, cluster, mask);
                            this.maxOps--;
                        }
                        if (this.maxOps < 0)
                            this.successful = false;
                    }
                    continue;
                }
                if (i + 1 < this.len)
                    this.mergeClusters(i, i + 2);
                continue;
            }
            if (j !== i) {
                this.glyph[j] = this.glyph[i];
                this.mask[j] = this.mask[i];
                this.cluster[j] = this.cluster[i];
                this.var1[j] = this.var1[i];
                this.var2[j] = this.var2[i];
                this.xAdvance[j] = this.xAdvance[i];
                this.yAdvance[j] = this.yAdvance[i];
                this.xOffset[j] = this.xOffset[i];
                this.yOffset[j] = this.yOffset[i];
            }
            j++;
        }
        this.len = j;
    }
    // Glyph flags. A missing start or end means the whole buffer, which is never rejected as too wide.
    unsafeToBreak(start, end) {
        this.setGlyphFlags(GLYPH_FLAG_UNSAFE_TO_BREAK | GLYPH_FLAG_UNSAFE_TO_CONCAT, start, end, true, false);
    }
    unsafeToConcat(start, end) {
        if ((this.flags & BUFFER_PRODUCE_UNSAFE_TO_CONCAT) === 0)
            return;
        this.setGlyphFlags(GLYPH_FLAG_UNSAFE_TO_CONCAT, start, end, false, false);
    }
    safeToInsertTatweel(start, end) {
        if ((this.flags & BUFFER_PRODUCE_SAFE_TO_INSERT_TATWEEL) === 0) {
            this.unsafeToBreak(start, end);
            return;
        }
        this.setGlyphFlags(GLYPH_FLAG_SAFE_TO_INSERT_TATWEEL, start, end, true, false);
    }
    unsafeToBreakFromOutbuffer(start, end) {
        this.setGlyphFlags(GLYPH_FLAG_UNSAFE_TO_BREAK | GLYPH_FLAG_UNSAFE_TO_CONCAT, start, end, true, true);
    }
    unsafeToConcatFromOutbuffer(start, end) {
        if ((this.flags & BUFFER_PRODUCE_UNSAFE_TO_CONCAT) === 0)
            return;
        this.setGlyphFlags(GLYPH_FLAG_UNSAFE_TO_CONCAT, start, end, false, true);
    }
    // Adds flags to the glyphs between start and end. An interior range leaves the cluster with the
    // minimum value alone. With fromOutbuffer, start indexes the out buffer.
    setGlyphFlags(flags, start, end, interior, fromOutbuffer) {
        if (start !== undefined && end !== undefined && (end < start || end - start > 255))
            return;
        const from = start ?? 0;
        const to = Math.min(end ?? this.len, this.len);
        if (interior && !fromOutbuffer && to - from < 2)
            return;
        if (!fromOutbuffer || !this.haveOutput) {
            if (!interior) {
                for (let k = from; k < to; k++)
                    this.mask[k] = this.mask[k] | flags;
                return;
            }
            const cluster = this.minCluster(this.cluster, from, to, 0xffffffff);
            this.flagOutsideCluster(this.cluster, this.mask, from, to, cluster, flags);
            return;
        }
        if (!interior) {
            for (let k = from; k < this.outLen; k++)
                this.omask[k] = this.omask[k] | flags;
            for (let k = this.idx; k < to; k++)
                this.mask[k] = this.mask[k] | flags;
            return;
        }
        let cluster = this.minCluster(this.cluster, this.idx, to, 0xffffffff);
        cluster = this.minCluster(this.ocluster, from, this.outLen, cluster);
        this.flagOutsideCluster(this.ocluster, this.omask, from, this.outLen, cluster, flags);
        this.flagOutsideCluster(this.cluster, this.mask, this.idx, to, cluster, flags);
    }
    minCluster(cl, start, end, cluster) {
        if (start >= end)
            return cluster;
        if (this.clusterLevel === CLUSTER_CHARACTERS)
            for (let i = start; i < end; i++)
                cluster = Math.min(cluster, cl[i]);
        return Math.min(cluster, cl[start], cl[end - 1]);
    }
    flagOutsideCluster(cl, mask, start, end, cluster, flags) {
        if (start >= end)
            return;
        const first = cl[start];
        const last = cl[end - 1];
        if (this.clusterLevel === CLUSTER_CHARACTERS || (cluster !== first && cluster !== last)) {
            for (let i = start; i < end; i++)
                if (cl[i] !== cluster)
                    mask[i] = mask[i] | flags;
            return;
        }
        // Monotone clusters: only one side can differ.
        if (cluster === first) {
            for (let i = end; start < i && cl[i - 1] !== first; i--)
                mask[i - 1] = mask[i - 1] | flags;
        }
        else {
            for (let i = start; i < end && cl[i] !== last; i++)
                mask[i] = mask[i] | flags;
        }
    }
    /** Recomputes the digest from the current glyphs. */
    updateDigest() {
        this.digest.clear();
        for (let i = 0; i < this.len; i++)
            this.digest.add(this.glyph[i]);
    }
}
function validCodepoint(c) {
    return c >= 0xd800 && (c <= 0xdfff || c > 0x10ffff) ? 0xfffd : c;
}
function growU32(a, capacity) {
    const out = new Uint32Array(capacity);
    out.set(a);
    return out;
}
function growI32(a, capacity) {
    const out = new Int32Array(capacity);
    out.set(a);
    return out;
}
