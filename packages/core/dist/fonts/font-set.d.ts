import { type Face, LibassCharmap } from '@akemisub/text';
import type { FontRecord } from './font-database.js';
import type { FontSelection, FontSelector } from './font-selector.js';
/** ASS_FONT_MAX_FACES */
export declare const MAX_FACES = 10;
/** Font description as ass_update_font builds it. */
export interface FontDesc {
    readonly family: string;
    readonly bold: number;
    readonly italic: number;
    readonly vertical: boolean;
    /** Event language ('ja', 'zh' or 'ko') for CJK fallback. Leave out when the event has none. */
    readonly language?: string;
}
/** What layout asks for fonts: a `FontManager`, or a helper's copy of its sets. */
export interface FontSets {
    fontSet(desc: FontDesc): FontSet | undefined;
    /** The face a description selects when its data is here. Loads and reports nothing. */
    loadedFace?(desc: FontDesc): Face | undefined;
}
/** A mirrored set cannot answer: only the manager's own sets add faces. */
export declare class FontNeededError extends Error {
    constructor();
}
/** Opens selected faces. Returns undefined while a face's data is not available yet. */
export interface FaceSource {
    open(record: FontRecord): Face | undefined;
}
/** Receives what libass would log while choosing faces. */
export interface FontSetListener {
    /** A face was selected for the set: the first one, or a fallback for `codepoint`. */
    selected?(set: FontSet, selection: FontSelection | undefined, codepoint: number): void;
    /** The selected face's data is not loaded yet. */
    pending?(set: FontSet, record: FontRecord): void;
    /** No face has the code point, after fallback. */
    glyphMissing?(set: FontSet, codepoint: number): void;
}
export declare class FontSet {
    readonly desc: FontDesc;
    readonly records: FontRecord[];
    readonly charmaps: LibassCharmap[];
    /** Face index of the last glyphIndex call. */
    face: number;
    /** Counts up when a face, a charmap choice or a missing code point is added. */
    version: number;
    /** Code points no face has, with the face libass draws the missing glyph from. */
    readonly misses: Map<number, number>;
    private mirrored;
    private readonly selector;
    private readonly source;
    private readonly listener;
    private constructor();
    /** ass_font_construct: undefined when no face can be selected for the description. */
    static create(desc: FontDesc, selector: FontSelector, source: FaceSource, listener?: FontSetListener): FontSet | undefined;
    /** A set that holds what `sync` gives it, and throws `FontNeededError` for the rest. */
    static mirror(desc: FontDesc): FontSet;
    /** Takes the faces and misses of the set this one mirrors. Faces are only appended. */
    sync(faces: readonly {
        readonly record: FontRecord;
        readonly face: Face;
        readonly charmap: number;
    }[], misses: Iterable<readonly [number, number]>): void;
    get faceCount(): number;
    /**
     * ass_font_get_index: the glyph for a code point, adding a fallback face when no face has it.
     * Sets `face`. Returns 0 when the glyph is missing.
     */
    glyphIndex(codepoint: number): number;
    private addMiss;
    private mirroredMiss;
    private addFace;
}
