import type { FontClass, FontInfo } from '@akemisub/text';
/** Where a face's data comes from. */
export type FontOrigin = 'embedded' | 'app' | 'catalog' | 'local' | 'default';
export interface FontSource {
    readonly origin: FontOrigin;
    /** File name for embedded fonts, URL or caller label otherwise. */
    readonly name: string;
    /** Face index inside a collection. */
    readonly faceIndex: number;
}
/** Answers check_glyph for one face, before or after its data is loaded. */
export interface GlyphCoverage {
    hasGlyph(codepoint: number): boolean;
}
export interface FontRecord {
    /** Unique per database, in the order faces were added. */
    readonly uid: number;
    readonly families: readonly string[];
    readonly fullNames: readonly string[];
    readonly postScriptName: string | undefined;
    readonly isPostScript: boolean;
    readonly weight: number;
    readonly styleFlags: number;
    /** Undefined for catalog faces, whose index has no class. */
    readonly fontClass?: FontClass | undefined;
    /** OS/2 ulCodePageRange1. */
    readonly codePages?: number;
    readonly source: FontSource;
    readonly coverage: GlyphCoverage;
}
export declare class FontDatabase {
    private readonly list;
    private nextUid;
    get records(): readonly FontRecord[];
    /** ass_font_provider_add_font. */
    add(info: FontInfo, source: FontSource, coverage: GlyphCoverage): FontRecord;
    /** A record with a uid that is not in the list, so selection by name never finds it. */
    createRecord(info: FontInfo, source: FontSource, coverage: GlyphCoverage): FontRecord;
    /** ass_font_provider_free for one origin: drops its faces and keeps the order of the rest. */
    removeOrigin(origin: FontOrigin): void;
}
