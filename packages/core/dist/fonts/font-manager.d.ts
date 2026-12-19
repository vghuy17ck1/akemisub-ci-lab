import type { Face, Woff2Kernel } from '@akemisub/text';
import type { AssEmbeddedFont } from '../ass/uuencode.js';
import type { FontFallbackEvent, FontLoadFailedEvent, FontMissingEvent, FontWarningEvent, GlyphMissingEvent } from '../errors/events.js';
import type { FontCatalog } from './font-catalog.js';
import { type FallbackEntry } from './font-fallback.js';
import { type FontFetcherOptions } from './font-fetcher.js';
import { FontSelector } from './font-selector.js';
import { type FontDesc, FontSet } from './font-set.js';
import { FontStore } from './font-store.js';
import { type FontUse } from './font-uses.js';
export type FontEvent = FontMissingEvent | FontLoadFailedEvent | FontWarningEvent | GlyphMissingEvent | FontFallbackEvent;
/** A font the app passes in: a URL, the file bytes, or bytes with a name for events. */
export type FontInput = string | URL | ArrayBuffer | Uint8Array | {
    readonly name: string;
    readonly data: ArrayBuffer | Uint8Array;
};
/** The fields of the Local Font Access API's FontData that akemisub uses. */
export interface LocalFontData {
    readonly family: string;
    readonly fullName: string;
    readonly postscriptName: string;
    blob(): Promise<Blob>;
}
export interface FontManagerOptions extends FontFetcherOptions {
    /** The WebAssembly WOFF2 decoder, when the kernels are on. Asked for each WOFF2 file. */
    readonly woff2Kernel?: () => Promise<Woff2Kernel | null>;
    /** Unpacks a WOFF or WOFF2 file elsewhere. null leaves it to the font store. */
    readonly unpackFont?: (data: Uint8Array) => Promise<Uint8Array | null>;
    readonly catalog?: FontCatalog;
    /** Name to URL, fetched when a script asks for the name. */
    readonly lazyFonts?: Readonly<Record<string, string>>;
    /** `window.queryLocalFonts`, bound, for apps that have asked for the permission. */
    readonly queryLocalFonts?: () => Promise<readonly LocalFontData[]>;
    /** ass_set_fonts default family, tried when a requested family has no match. */
    readonly defaultFamily?: string;
    /** Used as is when nothing else matches (libass's default font path). */
    readonly defaultFont?: FontInput;
    /**
     * Families tried, in this order, for a glyph the requested family lacks, before the loaded fonts
     * and the catalog. libass has no such list. See `setFallbackFamilies`.
     */
    readonly fallbackFamilies?: readonly (string | FallbackEntry)[];
    /** Look for a missing glyph in every loaded face, like fontconfig does. Default true. */
    readonly searchLoadedFonts?: boolean;
    /** Bytes of catalog, lazy and local font data kept loaded. Default 128 MiB. */
    readonly byteBudget?: number;
    /** Read font files exactly as FreeType does, so faces match libass. Default false. */
    readonly strictFonts?: boolean;
    readonly onEvent?: (event: FontEvent) => void;
    /** Font data arrived that an earlier frame had to render without. */
    readonly onFontsChanged?: () => void;
}
/** What `FontManager.configure` can change. */
export interface FontManagerConfig {
    readonly defaultFamily?: string | undefined;
    readonly lazyFonts?: Readonly<Record<string, string>>;
    readonly catalog?: FontCatalog;
}
export declare class FontManager {
    readonly store: FontStore;
    readonly selector: FontSelector;
    private options;
    private readonly fetcher;
    private readonly sets;
    private readonly catalogRecords;
    /** Catalog face per record uid. */
    private readonly catalogFaces;
    private readonly candidates;
    private readonly nameLoads;
    private pendingNames;
    private readonly loads;
    private readonly failed;
    private readonly reported;
    /** Evictable records, least recently used first. */
    private readonly lru;
    private protectedUids;
    private localFonts;
    private coverageLoad;
    private allCoverage;
    private readonly listener;
    private readonly chain;
    private readonly preparing;
    private loadCount;
    private constructor();
    /** Loads the default font, when given, and returns the manager. */
    static create(options?: FontManagerOptions): Promise<FontManager>;
    /** Replaces the script's `[Fonts]` faces. Starts a new track: events are sent again. */
    setScriptFonts(fonts: readonly AssEmbeddedFont[]): Promise<void>;
    /**
     * Sets the families tried first for a glyph the requested family lacks, in list order. A family
     * the app has not loaded yet is looked up in the catalog or the lazy and local fonts, and the
     * frame renders again when its data arrives.
     */
    setFallbackFamilies(families: readonly (string | FallbackEntry)[]): void;
    /**
     * Changes the default family, the lazy font map or the catalog after creation. A new catalog
     * replaces the old one's faces. Names the new lazy map lists are looked up again.
     */
    configure(update: FontManagerConfig): void;
    /** Uses one loaded face of another manager as the default font. False when it has none. */
    borrowDefaultFont(from: FontManager): boolean;
    /** Adds app fonts (engine.setFonts). Failed fonts are reported and skipped. */
    addFonts(inputs: readonly FontInput[]): Promise<void>;
    loadedFace(desc: FontDesc): Face | undefined;
    /**
     * The faces for a font description, as libass's font cache returns them. Undefined when nothing
     * matches; faces whose data is still loading are left out until it arrives.
     */
    fontSet(desc: FontDesc): FontSet | undefined;
    /**
     * Loads every face the uses overlapping [fromMs, toMs) need, earliest first, and keeps them
     * safe from eviction until the next prefetch. Resolves when done; failures are reported.
     */
    prefetch(uses: readonly FontUse[], fromMs?: number, toMs?: number): Promise<void>;
    /**
     * Resolves when the faces the uses need are loaded, or after `timeoutMs`. Unlike `whenLoaded`
     * it ignores loads for other uses, so fonts a later event needs do not hold up this frame.
     * True when every face is there.
     */
    waitForUses(uses: readonly FontUse[], timeoutMs: number): Promise<boolean>;
    /** True when a font could still arrive: a catalog, lazy fonts or the local fonts are set. */
    canFetch(): boolean;
    /** True while font data or catalog coverage is loading. @frameLoop */
    isLoading(): boolean;
    /** Resolves when no font data is loading, or after `timeoutMs`. True when nothing is pending. */
    whenLoaded(timeoutMs: number): Promise<boolean>;
    private invalidate;
    /** @frameLoop */
    private hasPending;
    private resolveUse;
    private prepareName;
    private loadName;
    private matchCatalog;
    private catalogCoverage;
    private catalogCandidates;
    private catalogCandidate;
    private loadCoverage;
    private load;
    private touch;
    private evict;
    private addInput;
    private reportMissing;
    private reportFallback;
    private reportGlyph;
    private reportLoadFailed;
}
