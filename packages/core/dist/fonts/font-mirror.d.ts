import { type FontDesc, FontSet, type FontSets } from './font-set.js';
import type { FaceFile, FontStore } from './font-store.js';
export interface SetCopy {
    readonly desc: FontDesc;
    /** Record uid and selected charmap of each face, in the set's order. */
    readonly faces: readonly (readonly [number, number])[];
    readonly misses: readonly (readonly [number, number])[];
}
/** What changed since the last update. It crosses threads as it is. */
export interface FontUpdate {
    /** Changes when the manager's sets were dropped. */
    readonly epoch: number;
    readonly files: readonly (readonly [number, FaceFile])[];
    /** Record uids whose data the manager no longer holds. */
    readonly dropped: readonly number[];
    readonly sets: readonly SetCopy[];
}
/**
 * The font files in shared memory, one copy for every mirror. Made by the manager's side: a file
 * is copied into shared memory once, and sending it then shares that copy.
 */
export declare class SharedFaceFiles {
    private readonly files;
    /** `file` of the record `uid`, in shared memory. */
    share(uid: number, file: FaceFile): FaceFile;
    /** The record's data is gone, so is its copy. */
    forget(uid: number): void;
    /** Drops the copies of the records `has` no longer holds. */
    prune(has: (uid: number) => boolean): void;
}
/** The manager's side, one for each mirror. */
export declare class FontFeed {
    private readonly store;
    private readonly sent;
    private readonly versions;
    private epoch;
    private readonly shared;
    constructor(store: FontStore, shared?: SharedFaceFiles);
    /** The update that brings the mirror up to `sets`. */
    next(epoch: number, sets: readonly FontSet[]): FontUpdate;
}
/** The fonts of a renderer that draws events for another. */
export declare class FontMirror implements FontSets {
    private readonly sets;
    private readonly faces;
    private epoch;
    fontSet(desc: FontDesc): FontSet;
    /** One of the mirrored sets, for a sample that can be drawn with any font. */
    anySet(): FontSet | undefined;
    /** Applies an update. True when the renderer has to drop its fonts (`fontsChanged`). */
    apply(update: FontUpdate): Promise<boolean>;
    private static open;
}
