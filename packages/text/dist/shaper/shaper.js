// The shaper interface layout code calls once per run, as libass's shape_harfbuzz calls
// hb_shape. @akemisub/text and @akemisub/shaper-harfbuzz both implement it.
import { DIRECTION_LTR } from '../shape/buffer.js';
/** One run of text in one font, script and direction. Callers reuse one instance. */
export class ShapeRun {
    /** Scaled and with font funcs set as the caller wants advances; required. */
    font = null;
    text = new Uint32Array(0);
    /** The shaper sees text[start, end) and shapes text[offset, offset + length) of it. */
    start = 0;
    end = 0;
    offset = 0;
    length = 0;
    /** ISO 15924 tag as uint32. */
    script = 0;
    direction = DIRECTION_LTR;
    /** BCP 47 language, '' for none. */
    language = '';
    features = [];
}
/** Shaped glyphs of one run in font scale units. Clusters are indices into `ShapeRun.text`. */
export class GlyphRunBuffer {
    len = 0;
    glyph;
    cluster;
    xAdvance;
    yAdvance;
    xOffset;
    yOffset;
    constructor(capacity = 64) {
        this.glyph = new Uint32Array(capacity);
        this.cluster = new Uint32Array(capacity);
        this.xAdvance = new Int32Array(capacity);
        this.yAdvance = new Int32Array(capacity);
        this.xOffset = new Int32Array(capacity);
        this.yOffset = new Int32Array(capacity);
    }
    /** Grows the arrays to hold `size` glyphs, dropping their contents. */
    reserve(size) {
        if (size <= this.glyph.length)
            return;
        let capacity = this.glyph.length || 1;
        while (capacity < size)
            capacity *= 2;
        this.glyph = new Uint32Array(capacity);
        this.cluster = new Uint32Array(capacity);
        this.xAdvance = new Int32Array(capacity);
        this.yAdvance = new Int32Array(capacity);
        this.xOffset = new Int32Array(capacity);
        this.yOffset = new Int32Array(capacity);
    }
}
