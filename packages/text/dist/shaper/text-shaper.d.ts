import type { GlyphRunBuffer, ShapeRun, Shaper } from './shaper.js';
export declare class TextShaper implements Shaper {
    readonly id = "@akemisub/text";
    readonly verifiedScripts: ReadonlySet<string>;
    private readonly buffer;
    prepare(run: ShapeRun): Promise<void>;
    shape(run: ShapeRun, out: GlyphRunBuffer): void;
}
