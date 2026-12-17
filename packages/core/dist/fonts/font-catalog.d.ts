import type { FetchLike } from './font-fetcher.js';
import { type FontIndex, type FontIndexFace } from './font-index.js';
export interface CatalogFace extends FontIndexFace {
    /** Position in the catalog, stable for its lifetime. */
    readonly id: number;
    /** Absolute font file URL. */
    readonly href: string;
}
export interface FontCatalog {
    /** Faces whose family, full name or PostScript name equals `name`, ASCII case-insensitive. */
    lookup(name: string): readonly CatalogFace[];
    /** check_glyph for a catalog face, or undefined while its coverage is not loaded. */
    hasGlyph(face: CatalogFace, codepoint: number): boolean | undefined;
    /** Loads coverage for these faces, or for every face when omitted. */
    loadCoverage(faces?: readonly CatalogFace[]): Promise<void>;
    /**
     * A face that has the code point, for libass's get_fallback, or undefined when none has it or
     * coverage is not loaded yet.
     */
    fallback(codepoint: number): CatalogFace | undefined;
    /** Every face that has the code point, in catalog order, for ranking. Empty while coverage is not loaded. */
    fallbackFaces(codepoint: number): readonly CatalogFace[];
}
/** The built-in catalog: an index file and its coverage shards, fetched over HTTP. */
export declare class UrlFontCatalog implements FontCatalog {
    readonly index: FontIndex;
    readonly faces: readonly CatalogFace[];
    private readonly byName;
    private readonly shardUrls;
    private readonly coverage;
    private readonly shardLoads;
    private readonly fetcher;
    private constructor();
    /** Fetches and checks an index. Relative URLs in it resolve against `indexUrl`. */
    static load(indexUrl: string, fetcher?: FetchLike): Promise<UrlFontCatalog>;
    /** A catalog from an index already in memory. */
    static fromIndex(json: unknown, indexUrl: string, fetcher?: FetchLike): UrlFontCatalog;
    lookup(name: string): readonly CatalogFace[];
    hasGlyph(face: CatalogFace, codepoint: number): boolean | undefined;
    loadCoverage(faces?: readonly CatalogFace[]): Promise<void>;
    fallback(codepoint: number): CatalogFace | undefined;
    fallbackFaces(codepoint: number): readonly CatalogFace[];
    private loadShard;
}
