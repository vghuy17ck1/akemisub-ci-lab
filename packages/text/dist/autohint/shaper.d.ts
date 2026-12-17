import type { Face } from '../face.js';
import { ShapeFont } from '../shape/font.js';
export declare class ClusterShaper {
    readonly font: ShapeFont;
    private readonly buf;
    private readonly refBuf;
    private gsubApplier;
    private gposApplier;
    private readonly spaceGlyph;
    glyphs: Uint32Array<ArrayBuffer>;
    advances: Int32Array<ArrayBuffer>;
    yOffsets: Int32Array<ArrayBuffer>;
    length: number;
    constructor(face: Face);
    shapeCluster(codepoints: readonly number[], featureTag: number): number;
    private fillBuffer;
    private runShape;
    private shapeFallback;
    private makeApplier;
}
