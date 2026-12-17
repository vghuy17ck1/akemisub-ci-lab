import type { Face } from './face.js';
import { type GlyphOutline } from './outline.js';
export declare class GlyfOutlines {
    private readonly face;
    protected view: DataView;
    private readonly glyf;
    private readonly glyfLength;
    private readonly loca;
    private readonly locaCount;
    private readonly longLoca;
    private readonly loc;
    constructor(face: Face);
    /** Byte range of a glyph inside glyf as [start, length], length 0 for empty glyphs. */
    location(glyph: number, out: Int32Array): void;
    /** glyf header bounds [xMin, yMin, xMax, yMax], zeros for empty glyphs. */
    headerBounds(glyph: number, out: Int32Array): void;
    /** The glyph whose hmtx and bounds give the metrics, following USE_MY_METRICS. */
    metricsGlyph(glyph: number, depth?: number): number;
    load(glyph: number, xScale: number, yScale: number, out: GlyphOutline): void;
    /** Unscaled x of phantom point pp1: xMin minus lsb, following USE_MY_METRICS. */
    phantomX(glyph: number): number;
    private loadGlyph;
    private loadSimple;
    private loadComposite;
}
