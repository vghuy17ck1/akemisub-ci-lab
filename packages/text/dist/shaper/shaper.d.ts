import { type Direction } from '../shape/buffer.js';
import type { ShapeFont } from '../shape/font.js';
import type { Feature } from '../shape/plan.js';
/** One run of text in one font, script and direction. Callers reuse one instance. */
export declare class ShapeRun {
    /** Scaled and with font funcs set as the caller wants advances; required. */
    font: ShapeFont | null;
    text: Uint32Array;
    /** The shaper sees text[start, end) and shapes text[offset, offset + length) of it. */
    start: number;
    end: number;
    offset: number;
    length: number;
    /** ISO 15924 tag as uint32. */
    script: number;
    direction: Direction;
    /** BCP 47 language, '' for none. */
    language: string;
    features: readonly Feature[];
}
/** Shaped glyphs of one run in font scale units. Clusters are indices into `ShapeRun.text`. */
export declare class GlyphRunBuffer {
    len: number;
    glyph: Uint32Array;
    cluster: Uint32Array;
    xAdvance: Int32Array;
    yAdvance: Int32Array;
    xOffset: Int32Array;
    yOffset: Int32Array;
    constructor(capacity?: number);
    /** Grows the arrays to hold `size` glyphs, dropping their contents. */
    reserve(size: number): void;
}
export interface Shaper {
    readonly id: string;
    /** ISO 15924 scripts this shaper passes the conformance suite for. */
    readonly verifiedScripts: ReadonlySet<string>;
    shape(run: ShapeRun, out: GlyphRunBuffer): void;
    /** Loads whatever shape() needs for the run, when that is not available synchronously. */
    prepare?(run: ShapeRun): Promise<void>;
}
