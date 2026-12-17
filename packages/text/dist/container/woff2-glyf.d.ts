/** Positions kept per glyph by `Woff2Glyf.index`, one for each substream read in turn. */
export declare const INDEX_STRIDE = 6;
export declare class Woff2Glyf {
    readonly numGlyphs: number;
    /** 0 for short loca offsets, 1 for long ones. */
    readonly indexFormat: number;
    private readonly nContourStream;
    private readonly nPointsStream;
    private readonly flagStream;
    private readonly glyphStream;
    private readonly compositeStream;
    private readonly bboxStream;
    private readonly instructionStream;
    private readonly overlapBitmap;
    private readonly bboxBitmap;
    private readonly contourPoints;
    private readonly points;
    private readonly glyph;
    /** `data` is the transformed table. */
    constructor(data: Uint8Array);
    /**
     * Walks every glyph without decoding its points and records where it starts in the substreams,
     * so that `buildAt` can rebuild any of them. Throws for a table `buildNext` cannot rebuild.
     */
    index(out: Uint32Array): void;
    /** Rebuilds glyph `i` from the positions `index` recorded. The bytes live until the next call. */
    buildAt(i: number, index: Uint32Array): Uint8Array;
    /**
     * Rebuilds glyph `i`, the one the substreams are at, as ReconstructGlyf writes it, without the
     * padding. The bytes live until the next call.
     */
    buildNext(i: number): Uint8Array;
    private haveBbox;
    private skipComposite;
}
