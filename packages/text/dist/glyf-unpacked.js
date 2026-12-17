import { GlyfOutlines } from './glyf.js';
const FIRST_ARENA_BYTES = 16 * 1024;
export class UnpackedGlyfOutlines extends GlyfOutlines {
    source;
    // the rebuilt glyphs, as they would be in glyf. It grows up to the size of that table.
    arena = new Uint8Array(FIRST_ARENA_BYTES);
    used = 0;
    starts;
    lengths; // -1 until the glyph is rebuilt
    constructor(face, source) {
        super(face);
        this.source = source;
        this.view = new DataView(this.arena.buffer);
        this.starts = new Int32Array(source.glyf.numGlyphs);
        this.lengths = new Int32Array(source.glyf.numGlyphs).fill(-1);
    }
    location(glyph, out) {
        out[0] = 0;
        out[1] = 0;
        if (!(glyph >= 0 && glyph < this.source.glyf.numGlyphs))
            return;
        if (this.lengths[glyph] < 0)
            this.rebuild(glyph);
        // GlyfOutlines.location treats less than a glyph header as empty
        if (this.lengths[glyph] < 10)
            return;
        out[0] = this.starts[glyph];
        out[1] = this.lengths[glyph];
    }
    rebuild(glyph) {
        const bytes = this.source.glyf.buildAt(glyph, this.source.index);
        const length = (bytes.length + 3) & ~3;
        if (this.used + length > this.arena.length) {
            const next = new Uint8Array(Math.max(this.used + length, this.arena.length * 2));
            next.set(this.arena);
            this.arena = next;
            // a reader that still holds the old view sees the same bytes at the same offsets
            this.view = new DataView(next.buffer);
        }
        this.arena.set(bytes, this.used);
        this.starts[glyph] = this.used;
        this.lengths[glyph] = length;
        this.used += length;
    }
}
