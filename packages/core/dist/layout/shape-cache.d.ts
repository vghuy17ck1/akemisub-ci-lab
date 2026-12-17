import type { GlyphRunBuffer, ShapeRun } from '@akemisub/text';
export declare class ShapeCache {
    hits: number;
    misses: number;
    private count;
    private glyphUsed;
    private textUsed;
    private pendingHash;
    private version;
    private skipped;
    private readonly table;
    private readonly hash;
    private readonly font;
    private readonly script;
    private readonly mode;
    private readonly lead;
    private readonly length;
    private readonly textLength;
    private readonly textStart;
    private readonly glyphStart;
    private readonly glyphCount;
    private readonly text;
    private readonly glyph;
    private readonly cluster;
    private readonly xAdvance;
    private readonly yAdvance;
    private readonly xOffset;
    private readonly yOffset;
    get entries(): number;
    /** How full the cache is, from 0 to 1: a store that does not fit clears it. */
    get fill(): number;
    /** @frameLoop */
    clear(): void;
    /**
     * Copies the glyphs of `run` into `out` when this input was shaped before. `fontId` names the
     * font object of the run, `features` the feature set (the three flags of `assFeatures`), and
     * `shaperVersion` changes when another shaper is registered.
     * @returns false on a miss, which `store` fills after the shaper ran
     * @frameLoop
     */
    lookup(run: ShapeRun, fontId: number, features: number, shaperVersion: number, out: GlyphRunBuffer): boolean;
    /** Keeps the glyphs of the run that the last missed `lookup` was for. @frameLoop */
    store(run: ShapeRun, fontId: number, features: number, out: GlyphRunBuffer): void;
    /** @frameLoop */
    private sameText;
    /** @frameLoop */
    private copyOut;
}
