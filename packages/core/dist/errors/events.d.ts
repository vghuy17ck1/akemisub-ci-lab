import type { AkemiSubError } from './akemisub-error.js';
/** Non-fatal reports. Each module adds its events here and lists them in `AkemiSubEventMap`. */
export interface ErrorEvent {
    readonly type: 'error';
    readonly error: AkemiSubError;
}
export type ParseWarningCode = 'ass-bad-font-data' | 'ass-bad-timestamp' | 'ass-duplicate-header' | 'ass-missing-playres' | 'ass-missing-playres-x' | 'ass-missing-playres-y' | 'ass-unknown-style';
export interface ParseWarningEvent {
    readonly type: 'parse-warning';
    readonly line: number;
    readonly code: ParseWarningCode;
    readonly message: string;
}
/** Text in a script no installed shaper is verified for; sent once per script per track. */
export interface ShapingUnverifiedEvent {
    readonly type: 'shaping-unverified';
    /** ISO 15924 tag, such as 'Arab'. */
    readonly script: string;
    /** Id of the shaper used instead. */
    readonly shaper: string;
}
/** No face matched a requested font by name; sent once per request per track. */
export interface FontMissingEvent {
    readonly type: 'font-missing';
    readonly family: string;
    /** libass weight: 400, 700 or an exact \b weight. */
    readonly bold: number;
    /** libass slant: 0, 100 or an exact \i value. */
    readonly italic: number;
    /** PostScript name or family of the face used instead, undefined when none. */
    readonly usedInstead: string | undefined;
}
/** A font file, catalog index or local font could not be loaded. */
export interface FontLoadFailedEvent {
    readonly type: 'font-load-failed';
    /** URL, file name, or 'local' for the Local Font Access API. */
    readonly source: string;
    readonly error: AkemiSubError;
}
/** A face was loaded although part of its file is damaged; sent each time the file is added. */
export interface FontWarningEvent {
    readonly type: 'font-warning';
    /** URL, file name, or the PostScript name of a local font. */
    readonly source: string;
    readonly faceIndex: number;
    /** 'font-maxp-truncated': maxp runs past the end of the file, libass shows the default font. */
    readonly code: 'font-maxp-truncated';
    readonly message: string;
}
/** No face has a glyph for a code point, after fallback; sent once per font and code point per track. */
export interface GlyphMissingEvent {
    readonly type: 'glyph-missing';
    readonly family: string;
    readonly bold: number;
    readonly italic: number;
    readonly codepoint: number;
}
/** A glyph came from a face other than the requested family; sent once per font, face and match. */
export interface FontFallbackEvent {
    readonly type: 'font-fallback';
    readonly family: string;
    readonly bold: number;
    readonly italic: number;
    /** The first code point that needed the face. */
    readonly codepoint: number;
    /** PostScript name or family of the face used. */
    readonly usedFace: string;
    /** How it was found: 'fallback-list', 'fallback' (catalog), 'loaded-face' or 'default-font'. */
    readonly match: 'fallback-list' | 'fallback' | 'loaded-face' | 'default-font';
}
export interface AkemiSubEventMap {
    error: ErrorEvent;
    'parse-warning': ParseWarningEvent;
    'shaping-unverified': ShapingUnverifiedEvent;
    'font-missing': FontMissingEvent;
    'font-load-failed': FontLoadFailedEvent;
    'font-warning': FontWarningEvent;
    'glyph-missing': GlyphMissingEvent;
    'font-fallback': FontFallbackEvent;
}
export type AkemiSubEventType = keyof AkemiSubEventMap;
export type AkemiSubEvent = AkemiSubEventMap[AkemiSubEventType];
export type AkemiSubEventListener<T extends AkemiSubEventType> = (event: AkemiSubEventMap[T]) => void;
