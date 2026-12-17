/** The glyf and loca tables of one font, as `reconstructWoff2` needs them. */
export interface Woff2GlyfParts {
    /** The rebuilt glyf table, each glyph padded to 4 bytes. Valid until the next call. */
    readonly glyf: Uint8Array;
    /** Offset of each glyph in `glyf`, and the length of the table as the last value. */
    readonly offsets: Uint32Array;
    /** The xMin of each glyph, 0 for an empty one. */
    readonly xMins: Int16Array;
    readonly numGlyphs: number;
    /** 0 for short loca offsets, 1 for long ones. */
    readonly indexFormat: number;
}
export interface Woff2Kernel {
    /**
     * Decodes a Brotli stream into `out`, which holds exactly the decoded size. Awaits `pause` between
     * metablocks once `pauseMs` of work has passed. `dictionary` is called only when the stream uses
     * the static dictionary. Resolves false, with `out` untouched, when the stream was not decoded.
     */
    brotli(compressed: Uint8Array, out: Uint8Array, dictionary: () => Promise<Uint8Array>, pause: () => Promise<void>, pauseMs: number): Promise<boolean>;
    /**
     * Rebuilds glyf and loca from a transformed glyf table. `glyfLength` is the size the directory
     * gives for the rebuilt table. Null when the table was not rebuilt.
     */
    glyf(table: Uint8Array, locaLength: number, glyfLength: number): Woff2GlyfParts | null;
    /** Called when a font is done, so the kernel can free its memory. */
    release(): void;
}
