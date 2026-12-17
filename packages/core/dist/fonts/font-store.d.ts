import { type Face, type FontInfo, type Woff2Kernel } from '@akemisub/text';
import { FontDatabase, type FontOrigin, type FontRecord, type FontSource, type GlyphCoverage } from './font-database.js';
import type { FaceSource } from './font-set.js';
export interface AddedFontFile {
    readonly records: readonly FontRecord[];
    /** Faces libass would skip: unreadable, no outlines or no family name. */
    readonly skippedFaces: readonly number[];
}
/** The decoded bytes of a face, for another thread to read it again. */
export interface FaceFile {
    readonly data: Uint8Array;
    readonly faceIndex: number;
    readonly strict: boolean;
}
export declare class FontStore implements FaceSource {
    readonly db: FontDatabase;
    private readonly faces;
    private readonly sizes;
    private readonly files;
    private readonly strict;
    private readonly onMaxpClipped;
    private readonly woff2Kernel;
    private readonly unpack;
    /** `strict` reads fonts exactly as FreeType does, see `FontFileOptions`. */
    constructor(strict?: boolean, onMaxpClipped?: (name: string, faceIndex: number) => void, woff2Kernel?: () => Promise<Woff2Kernel | null>, unpack?: (data: Uint8Array) => Promise<Uint8Array | null>);
    /**
     * Registers every usable face of a TrueType, OpenType, TTC, WOFF or WOFF2 file, in face order.
     * Throws `font-load-failed` when the file cannot be read at all.
     */
    addFile(data: Uint8Array, origin: FontOrigin, name: string): Promise<AddedFontFile>;
    /** Loads the first usable face of a file as a record outside the database (the default font). */
    addUnlisted(data: Uint8Array, origin: FontOrigin, name: string): Promise<FontRecord>;
    /** Registers a face another store has loaded, as a record outside the database. */
    borrow(record: FontRecord, face: Face, bytes: number): FontRecord;
    /** Registers a face by its metadata only; its data comes later through `attach`. */
    addRecord(info: FontInfo, source: FontSource, coverage: GlyphCoverage): FontRecord;
    /**
     * Loads the data of a record added with `addRecord`. Throws `font-load-failed` when the file
     * or the face is unusable.
     */
    attach(record: FontRecord, data: Uint8Array): Promise<void>;
    /** Frees a record's data; the record stays selectable and can be attached again. */
    detach(record: FontRecord): void;
    /** Bytes of font data held for a record, 0 when not loaded. */
    bytes(record: FontRecord): number;
    /** Drops all faces of an origin, such as the previous script's embedded fonts. */
    removeOrigin(origin: FontOrigin): void;
    /** The bytes of a loaded face, by record uid. */
    file(uid: number): FaceFile | undefined;
    private readFile;
    isLoaded(record: FontRecord): boolean;
    open(record: FontRecord): Face | undefined;
}
