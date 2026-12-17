// Syllable helpers shared by the Indic, Khmer, Myanmar and USE shapers. Ported from HarfRust
// harfrust/src/ot/shaper/syllabic.rs and Buffer::next_syllable (e55117d).
import { BUFFER_DO_NOT_INSERT_DOTTED_CIRCLE, SCRATCH_HAS_BROKEN_SYLLABLE, } from '../buffer.js';
import { SyllableScratch } from '../machines/scratch.js';
const MAX_SYLLABLE_LENGTH = 64;
const DOTTED_CIRCLE = 0x25cc;
// Glyph var bytes the syllabic shapers use: the syllable in var1, category and position in var2.
export function syllableOf(b, i) {
    return b.var1[i] >>> 24;
}
export function setSyllable(b, i, value) {
    b.var1[i] = ((b.var1[i] & 0x00ffffff) | (value << 24)) >>> 0;
}
export function categoryOf(b, i) {
    return (b.var2[i] >>> 16) & 0xff;
}
export function setCategory(b, i, value) {
    b.var2[i] = ((b.var2[i] & 0xff00ffff) | (value << 16)) >>> 0;
}
export function positionOf(b, i) {
    return b.var2[i] >>> 24;
}
export function setPosition(b, i, value) {
    b.var2[i] = ((b.var2[i] & 0x00ffffff) | (value << 24)) >>> 0;
}
/** Reusable inputs and outputs of a syllable machine run. */
export class SyllableRun {
    categories = new Uint8Array(0);
    syllables = new Uint8Array(0);
    machine = new SyllableScratch();
    /** Copies the category byte of each glyph into `categories`. */
    load(b) {
        const n = b.len;
        if (this.categories.length < n) {
            this.categories = new Uint8Array(n);
            this.syllables = new Uint8Array(n);
        }
        for (let i = 0; i < n; i++)
            this.categories[i] = categoryOf(b, i);
    }
    /** Writes the machine's syllables to the glyphs; flags the buffer when one is broken. */
    store(b, broken) {
        for (let i = 0; i < b.len; i++)
            setSyllable(b, i, this.syllables[i]);
        if (broken)
            b.scratchFlags |= SCRATCH_HAS_BROKEN_SYLLABLE;
    }
}
/** End of the syllable that starts at `start`, cut at MAX_SYLLABLE_LENGTH glyphs. */
export function nextSyllable(b, start) {
    if (start >= b.len)
        return start;
    const end = start + Math.min(b.len - start, MAX_SYLLABLE_LENGTH);
    const syllable = syllableOf(b, start);
    let i = start + 1;
    while (i < end && syllableOf(b, i) === syllable)
        i++;
    return i;
}
/** Marks each syllable unsafe to break inside. */
export function unsafeToBreakSyllables(b) {
    let start = 0;
    let end = nextSyllable(b, 0);
    while (start < b.len) {
        b.unsafeToBreak(start, end);
        start = end;
        end = nextSyllable(b, start);
    }
}
/**
 * Gives each piece of a syllable longer than MAX_SYLLABLE_LENGTH its own serial, so walks before
 * and after substitutions see the same pieces, and keeps the pieces in one cluster.
 */
export function limitSyllableLength(b) {
    let serial = 1;
    let firstPiece = 0;
    let start = 0;
    let end = nextSyllable(b, 0);
    while (start < b.len) {
        const syllable = syllableOf(b, start);
        if (end >= b.len || syllableOf(b, end) !== syllable) {
            if (firstPiece < start)
                b.mergeClusters(firstPiece, end);
            firstPiece = end;
        }
        const value = (serial << 4) | (syllable & 0x0f);
        for (let i = start; i < end; i++)
            setSyllable(b, i, value);
        serial = serial === 15 ? 1 : serial + 1;
        start = end;
        end = nextSyllable(b, start);
    }
}
/**
 * Inserts a dotted circle at the start of each broken syllable, after any repha. Returns true
 * when it ran. `repha` and `position` are -1 when the shaper has none.
 */
export function insertDottedCircles(font, b, brokenType, category, repha, position) {
    if ((b.flags & BUFFER_DO_NOT_INSERT_DOTTED_CIRCLE) !== 0)
        return false;
    if ((b.scratchFlags & SCRATCH_HAS_BROKEN_SYLLABLE) === 0)
        return false;
    const glyph = font.funcs.nominalGlyph(DOTTED_CIRCLE);
    if (glyph === 0)
        return false;
    let var2 = (category & 0xff) << 16;
    if (position >= 0)
        var2 |= position << 24;
    b.clearOutput();
    b.idx = 0;
    let lastSyllable = 0;
    while (b.idx < b.len && b.successful) {
        const syllable = syllableOf(b, b.idx);
        if (lastSyllable !== syllable && (syllable & 0x0f) === brokenType) {
            lastSyllable = syllable;
            const mask = b.mask[b.idx];
            const cluster = b.cluster[b.idx];
            while (repha >= 0 &&
                b.idx < b.len &&
                b.successful &&
                syllableOf(b, b.idx) === lastSyllable &&
                categoryOf(b, b.idx) === repha) {
                b.nextGlyph();
            }
            const at = b.outLen;
            b.outputInfo(glyph, mask, cluster);
            if (b.outLen > at) {
                b.ovar1[at] = (syllable << 24) >>> 0;
                b.ovar2[at] = var2 >>> 0;
            }
        }
        else {
            b.nextGlyph();
        }
    }
    b.sync();
    return true;
}
/** Pause that clears the syllables once the syllable features are done. */
export function clearSyllables(_plan, _font, b) {
    for (let i = 0; i < b.len; i++)
        setSyllable(b, i, 0);
    return false;
}
