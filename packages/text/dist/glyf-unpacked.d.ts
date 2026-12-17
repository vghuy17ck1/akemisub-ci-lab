import type { UnpackedGlyf } from './container/woff2-unpacked.js';
import type { Face } from './face.js';
import { GlyfOutlines } from './glyf.js';
export declare class UnpackedGlyfOutlines extends GlyfOutlines {
    private readonly source;
    private arena;
    private used;
    private readonly starts;
    private readonly lengths;
    constructor(face: Face, source: UnpackedGlyf);
    location(glyph: number, out: Int32Array): void;
    private rebuild;
}
