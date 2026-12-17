// Karaoke effects shape the same few syllables again and again, so the glyphs of a run are kept
// under the full input of the shaper: font object, script, direction, features and the text it
// sees. The language of a run follows from its script and the track, which the cache belongs to.
// Nothing is hashed from strings, and a hash match is compared in full.
const MAX_ENTRIES = 4096;
const TABLE_SIZE = 8192; // twice the entries, a power of two
const MAX_GLYPHS = 16384;
const MAX_TEXT = 65536; // code points of all keys
const MAX_KEY_TEXT = 256; // a longer text is shaped every time
export class ShapeCache {
    hits = 0;
    misses = 0;
    count = 0;
    glyphUsed = 0;
    textUsed = 0;
    pendingHash = 0;
    version = 0;
    skipped = false; // the run of the last lookup is too long to keep
    table = new Int32Array(TABLE_SIZE); // entry + 1, 0 is a free slot
    hash = new Int32Array(MAX_ENTRIES);
    font = new Int32Array(MAX_ENTRIES);
    script = new Uint32Array(MAX_ENTRIES);
    mode = new Int32Array(MAX_ENTRIES); // direction and feature set
    lead = new Int32Array(MAX_ENTRIES); // offset - start
    length = new Int32Array(MAX_ENTRIES);
    textLength = new Int32Array(MAX_ENTRIES); // end - start
    textStart = new Int32Array(MAX_ENTRIES);
    glyphStart = new Int32Array(MAX_ENTRIES);
    glyphCount = new Int32Array(MAX_ENTRIES);
    text = new Uint32Array(MAX_TEXT);
    glyph = new Uint32Array(MAX_GLYPHS);
    cluster = new Int32Array(MAX_GLYPHS); // relative to run.offset
    xAdvance = new Int32Array(MAX_GLYPHS);
    yAdvance = new Int32Array(MAX_GLYPHS);
    xOffset = new Int32Array(MAX_GLYPHS);
    yOffset = new Int32Array(MAX_GLYPHS);
    get entries() {
        return this.count;
    }
    /** How full the cache is, from 0 to 1: a store that does not fit clears it. */
    get fill() {
        return Math.max(this.count / MAX_ENTRIES, this.glyphUsed / MAX_GLYPHS, this.textUsed / MAX_TEXT);
    }
    /** @frameLoop */
    clear() {
        this.table.fill(0);
        this.count = 0;
        this.glyphUsed = 0;
        this.textUsed = 0;
    }
    /**
     * Copies the glyphs of `run` into `out` when this input was shaped before. `fontId` names the
     * font object of the run, `features` the feature set (the three flags of `assFeatures`), and
     * `shaperVersion` changes when another shaper is registered.
     * @returns false on a miss, which `store` fills after the shaper ran
     * @frameLoop
     */
    lookup(run, fontId, features, shaperVersion, out) {
        if (this.version !== shaperVersion) {
            this.clear();
            this.version = shaperVersion;
        }
        const textLength = run.end - run.start;
        if (textLength > MAX_KEY_TEXT) {
            this.skipped = true;
            return false;
        }
        this.skipped = false;
        const mode = (features << 4) | run.direction;
        const lead = run.offset - run.start;
        const text = run.text;
        let h = Math.imul(fontId, 0x01000193) ^ run.script;
        h = Math.imul(h ^ mode, 0x01000193);
        h = Math.imul(h ^ lead, 0x01000193);
        h = Math.imul(h ^ run.length, 0x01000193);
        h = Math.imul(h ^ textLength, 0x01000193);
        for (let i = 0; i < textLength; i++)
            h = Math.imul(h ^ text[run.start + i], 0x01000193);
        h ^= h >>> 15;
        this.pendingHash = h;
        for (let slot = h & (TABLE_SIZE - 1);; slot = (slot + 1) & (TABLE_SIZE - 1)) {
            const found = this.table[slot] - 1;
            if (found < 0) {
                this.misses++;
                return false;
            }
            if (this.hash[found] === h &&
                this.font[found] === fontId &&
                this.script[found] === run.script &&
                this.mode[found] === mode &&
                this.lead[found] === lead &&
                this.length[found] === run.length &&
                this.textLength[found] === textLength &&
                this.sameText(found, text, run.start, textLength)) {
                this.hits++;
                this.copyOut(found, run.offset, out);
                return true;
            }
        }
    }
    /** Keeps the glyphs of the run that the last missed `lookup` was for. @frameLoop */
    store(run, fontId, features, out) {
        if (this.skipped)
            return;
        const textLength = run.end - run.start;
        const glyphs = out.len;
        if (glyphs > MAX_GLYPHS || textLength > MAX_TEXT)
            return;
        if (this.count === MAX_ENTRIES ||
            this.glyphUsed + glyphs > MAX_GLYPHS ||
            this.textUsed + textLength > MAX_TEXT) {
            this.clear();
        }
        const e = this.count++;
        let slot = this.pendingHash & (TABLE_SIZE - 1);
        while (this.table[slot] !== 0)
            slot = (slot + 1) & (TABLE_SIZE - 1);
        this.table[slot] = e + 1;
        this.hash[e] = this.pendingHash;
        this.font[e] = fontId;
        this.script[e] = run.script;
        this.mode[e] = (features << 4) | run.direction;
        this.lead[e] = run.offset - run.start;
        this.length[e] = run.length;
        this.textLength[e] = textLength;
        this.textStart[e] = this.textUsed;
        for (let i = 0; i < textLength; i++) {
            this.text[this.textUsed + i] = run.text[run.start + i];
        }
        this.textUsed += textLength;
        this.glyphStart[e] = this.glyphUsed;
        this.glyphCount[e] = glyphs;
        const g = this.glyphUsed;
        for (let j = 0; j < glyphs; j++) {
            this.glyph[g + j] = out.glyph[j];
            this.cluster[g + j] = out.cluster[j] - run.offset;
            this.xAdvance[g + j] = out.xAdvance[j];
            this.yAdvance[g + j] = out.yAdvance[j];
            this.xOffset[g + j] = out.xOffset[j];
            this.yOffset[g + j] = out.yOffset[j];
        }
        this.glyphUsed += glyphs;
    }
    /** @frameLoop */
    sameText(e, text, start, length) {
        const at = this.textStart[e];
        for (let i = 0; i < length; i++) {
            if (this.text[at + i] !== text[start + i])
                return false;
        }
        return true;
    }
    /** @frameLoop */
    copyOut(e, offset, out) {
        const count = this.glyphCount[e];
        const g = this.glyphStart[e];
        // frame-loop-ignore: grows only when a run has more glyphs than any earlier one
        out.reserve(count);
        for (let j = 0; j < count; j++) {
            out.glyph[j] = this.glyph[g + j];
            out.cluster[j] = this.cluster[g + j] + offset;
            out.xAdvance[j] = this.xAdvance[g + j];
            out.yAdvance[j] = this.yAdvance[g + j];
            out.xOffset[j] = this.xOffset[g + j];
            out.yOffset[j] = this.yOffset[g + j];
        }
        out.len = count;
    }
}
