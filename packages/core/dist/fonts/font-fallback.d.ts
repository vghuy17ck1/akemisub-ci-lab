import type { FontClass } from '@akemisub/text';
import type { FontRecord, GlyphCoverage } from './font-database.js';
import { type FontFallback } from './font-selector.js';
/** A family in the fallback list. */
export interface FallbackEntry {
    readonly family: string;
    /** Primary language subtag. Entries that match the event's language are tried first. */
    readonly lang?: string;
    /** Only used for glyphs of these scripts, such as 'Han' or 'Hangul'. */
    readonly scripts?: readonly string[];
}
/** A face the chain can rank: a loaded record, or a catalog face by its index data. */
export interface FallbackFace {
    readonly families: readonly string[];
    readonly weight: number;
    readonly styleFlags: number;
    readonly fontClass?: FontClass | undefined;
    readonly codePages?: number | undefined;
    readonly coverage: GlyphCoverage;
}
/** What the chain needs from the manager that owns it. */
export interface FallbackHost {
    records(): readonly FontRecord[];
    /** Registers the catalog faces named `name`, so their coverage can be asked. */
    registerName(name: string): void;
    /** Catalog faces that have the code point, in catalog order. Starts loading coverage if needed. */
    catalogFaces(codepoint: number): readonly FallbackFace[];
    /** False while data or coverage is still loading, so a missing result may change. */
    settled(): boolean;
}
/** Checks fallback list entries and returns them as entries. Throws `invalid-argument`. */
export declare function parseFallbackEntries(input: readonly (string | FallbackEntry)[]): readonly FallbackEntry[];
export declare class FallbackChain {
    private entries;
    private readonly host;
    private readonly searchLoaded;
    private readonly cache;
    private readonly requestedClasses;
    private readonly languages;
    constructor(host: FallbackHost, searchLoaded: boolean);
    setFamilies(entries: readonly FallbackEntry[]): void;
    clear(): void;
    /**
     * The family to try for `codepoint`, or undefined when nothing has it. `family` is the requested
     * family, whose class guides the ranking. `language` is the event language, if it has one.
     */
    find(family: string, codepoint: number, bold: number, italic: number, language?: string): FontFallback | undefined;
    private requestedClass;
    private fromList;
    private fromLoaded;
    private fromCatalog;
    private best;
    private languageRank;
}
