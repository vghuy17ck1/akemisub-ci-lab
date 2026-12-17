import { type Buffer } from '../buffer.js';
import type { ShapeFont } from '../font.js';
import { SyllableScratch } from '../machines/scratch.js';
import type { ShapePlan } from '../plan.js';
export declare function syllableOf(b: Buffer, i: number): number;
export declare function setSyllable(b: Buffer, i: number, value: number): void;
export declare function categoryOf(b: Buffer, i: number): number;
export declare function setCategory(b: Buffer, i: number, value: number): void;
export declare function positionOf(b: Buffer, i: number): number;
export declare function setPosition(b: Buffer, i: number, value: number): void;
/** Reusable inputs and outputs of a syllable machine run. */
export declare class SyllableRun {
    categories: Uint8Array<ArrayBuffer>;
    syllables: Uint8Array<ArrayBuffer>;
    readonly machine: SyllableScratch;
    /** Copies the category byte of each glyph into `categories`. */
    load(b: Buffer): void;
    /** Writes the machine's syllables to the glyphs; flags the buffer when one is broken. */
    store(b: Buffer, broken: boolean): void;
}
/** End of the syllable that starts at `start`, cut at MAX_SYLLABLE_LENGTH glyphs. */
export declare function nextSyllable(b: Buffer, start: number): number;
/** Marks each syllable unsafe to break inside. */
export declare function unsafeToBreakSyllables(b: Buffer): void;
/**
 * Gives each piece of a syllable longer than MAX_SYLLABLE_LENGTH its own serial, so walks before
 * and after substitutions see the same pieces, and keeps the pieces in one cluster.
 */
export declare function limitSyllableLength(b: Buffer): void;
/**
 * Inserts a dotted circle at the start of each broken syllable, after any repha. Returns true
 * when it ran. `repha` and `position` are -1 when the shaper has none.
 */
export declare function insertDottedCircles(font: ShapeFont, b: Buffer, brokenType: number, category: number, repha: number, position: number): boolean;
/** Pause that clears the syllables once the syllable features are done. */
export declare function clearSyllables(_plan: ShapePlan, _font: ShapeFont, b: Buffer): boolean;
