import { type GlyphRunBuffer, type ShapeRun, type Shaper } from '@akemisub/text';
import type { HarfBuzz } from './harfbuzz.js';
export declare class HarfBuzzShaper implements Shaper {
    readonly id = "@akemisub/shaper-harfbuzz";
    readonly verifiedScripts: ReadonlySet<string>;
    private readonly hb;
    private readonly buffer;
    private readonly funcs;
    private readonly slots;
    private readonly fonts;
    private readonly released;
    private readonly languages;
    private readonly box;
    private readonly origin;
    private scratch;
    private scratchSize;
    constructor(hb: HarfBuzz);
    shape(run: ShapeRun, out: GlyphRunBuffer): void;
    private font;
    private hbFont;
    private language;
    /** Pointer to at least `size` bytes of scratch memory. */
    private reserve;
    private static readonly MEMORY_MODE_DUPLICATE;
}
