import { SetDigest } from './set-digest.js';
export declare const DIRECTION_INVALID = 0;
export declare const DIRECTION_LTR = 4;
export declare const DIRECTION_RTL = 5;
export declare const DIRECTION_TTB = 6;
export declare const DIRECTION_BTT = 7;
export type Direction = 0 | 4 | 5 | 6 | 7;
export declare function isHorizontal(d: Direction): boolean;
export declare function isVertical(d: Direction): boolean;
export declare function isForward(d: Direction): boolean;
export declare function isBackward(d: Direction): boolean;
export declare function reverseDirection(d: Direction): Direction;
/** Buffer flags (hb_buffer_flags_t). */
export declare const BUFFER_BOT = 1;
export declare const BUFFER_EOT = 2;
export declare const BUFFER_PRESERVE_DEFAULT_IGNORABLES = 4;
export declare const BUFFER_REMOVE_DEFAULT_IGNORABLES = 8;
export declare const BUFFER_DO_NOT_INSERT_DOTTED_CIRCLE = 16;
export declare const BUFFER_PRODUCE_UNSAFE_TO_CONCAT = 64;
export declare const BUFFER_PRODUCE_SAFE_TO_INSERT_TATWEEL = 128;
/** Glyph flags kept in the low mask bits. */
export declare const GLYPH_FLAG_UNSAFE_TO_BREAK = 1;
export declare const GLYPH_FLAG_UNSAFE_TO_CONCAT = 2;
export declare const GLYPH_FLAG_SAFE_TO_INSERT_TATWEEL = 4;
export declare const GLYPH_FLAG_DEFINED = 7;
/** Cluster levels (hb_buffer_cluster_level_t). */
export declare const CLUSTER_MONOTONE_GRAPHEMES = 0;
export declare const CLUSTER_MONOTONE_CHARACTERS = 1;
export declare const CLUSTER_CHARACTERS = 2;
export declare const CLUSTER_GRAPHEMES = 3;
export declare const SCRATCH_HAS_FRACTION_SLASH = 1;
export declare const SCRATCH_HAS_DEFAULT_IGNORABLES = 2;
export declare const SCRATCH_HAS_SPACE_FALLBACK = 4;
export declare const SCRATCH_HAS_GPOS_ATTACHMENT = 8;
export declare const SCRATCH_HAS_CGJ = 16;
export declare const SCRATCH_HAS_BROKEN_SYLLABLE = 32;
export declare const SCRATCH_HAS_VARIATION_SELECTOR_FALLBACK = 64;
export declare const SCRATCH_HAS_CONTINUATIONS = 128;
export declare const SCRATCH_AAT_HAS_DELETED = 256;
export declare const UPROPS_GC = 31;
export declare const UPROPS_IGNORABLE = 32;
export declare const UPROPS_HIDDEN = 64;
export declare const UPROPS_CONTINUATION = 128;
export declare const UPROPS_CF_ZWJ = 256;
export declare const UPROPS_CF_ZWNJ = 512;
export declare const UPROPS_CF_VS = 1024;
export declare const UPROPS_CF_AAT_DELETED = 2048;
export declare const GPROPS_BASE = 2;
export declare const GPROPS_LIGATURE = 4;
export declare const GPROPS_MARK = 8;
export declare const GPROPS_SUBSTITUTED = 16;
export declare const GPROPS_LIGATED = 32;
export declare const GPROPS_MULTIPLIED = 64;
export declare const GPROPS_PRESERVE = 112;
export declare const ATTACH_TYPE_MARK = 1;
export declare const ATTACH_TYPE_CURSIVE = 2;
export declare function ligId(v1: number): number;
export declare function ligComp(v1: number): number;
export declare function ligNumComps(v1: number): number;
export declare function ligNumCompsInLigation(v1: number): number;
export declare function withLigProps(v1: number, props: number): number;
export declare function ligPropsForLigature(id: number, numComps: number): number;
export declare function ligPropsForMark(id: number, comp: number): number;
export declare function isUnicodeMark(v2: number): boolean;
export declare function modifiedCcc(v2: number): number;
export declare function isDefaultIgnorableInfo(v1: number, v2: number): boolean;
export declare function isZwnj(v2: number): boolean;
export declare function isZwj(v2: number): boolean;
export declare function isAatDeleted(v2: number): boolean;
/** Unicode props marking a glyph that AAT morx deleted. */
export declare function withAatDeleted(v2: number): number;
export declare function isVariationSelectorInfo(v2: number): boolean;
export declare class Buffer {
    flags: number;
    clusterLevel: number;
    /** Glyph that replaces default ignorables, or -1 for the space glyph. */
    invisible: number;
    /** Glyph for variation selectors the font does not map, or -1. */
    notFoundVariationSelector: number;
    direction: Direction;
    /** ISO 15924 tag, 0 when unset. */
    script: number;
    /** BCP 47 language, lowercase. Empty when unset. */
    language: string;
    successful: boolean;
    haveOutput: boolean;
    haveSeparateOutput: boolean;
    havePositions: boolean;
    idx: number;
    len: number;
    outLen: number;
    serial: number;
    scratchFlags: number;
    maxLen: number;
    maxOps: number;
    /** Up to five code points before the text, nearest first. */
    readonly preContext: Uint32Array<ArrayBuffer>;
    preContextLength: number;
    /** Up to five code points after the text. */
    readonly postContext: Uint32Array<ArrayBuffer>;
    postContextLength: number;
    readonly digest: SetDigest;
    glyph: Uint32Array;
    mask: Uint32Array;
    cluster: Uint32Array;
    var1: Uint32Array;
    var2: Uint32Array;
    oglyph: Uint32Array;
    omask: Uint32Array;
    ocluster: Uint32Array;
    ovar1: Uint32Array;
    ovar2: Uint32Array;
    private aglyph;
    private amask;
    private acluster;
    private avar1;
    private avar2;
    xAdvance: Int32Array;
    yAdvance: Int32Array;
    xOffset: Int32Array;
    yOffset: Int32Array;
    attachChain: Int16Array;
    attachType: Uint8Array;
    private capacity;
    constructor(capacity?: number);
    /** Empties the buffer and resets segment properties, keeping its storage. */
    clear(): void;
    /** `clear` plus flags, cluster level and replacement glyphs. */
    reset(): void;
    /** Appends one code point with its cluster value. */
    add(codepoint: number, cluster: number): void;
    /**
     * hb_buffer_add_utf32 on text[start, end): appends text[offset, offset + length) with
     * clusters counted from `start`, and keeps up to five code points on each side as context.
     * Surrogates and code points above U+10FFFF become U+FFFD.
     */
    addCodepoints(text: Uint32Array, start: number, end: number, offset: number, length: number): void;
    /** Appends text with UTF-16 indices as clusters. Lone surrogates become U+FFFD. */
    addText(text: string): void;
    ensure(size: number): boolean;
    private setSeparateOutput;
    chargeOps(count: number): boolean;
    enter(): void;
    leave(): void;
    backtrackLen(): number;
    lookaheadLen(): number;
    allocateLigId(): number;
    initUnicodeProps(i: number): void;
    initOutUnicodeProps(i: number): void;
    private unicodePropsFor;
    setContinuation(i: number): void;
    /** Sets the general category and clears the high props byte. */
    setGeneralCategory(i: number, gc: number): void;
    setModifiedCcc(i: number, value: number): void;
    setVariationSelector(i: number, customize: boolean): void;
    reverse(): void;
    reverseRange(start: number, end: number): void;
    swapOut(i: number, j: number): void;
    swap(i: number, j: number): void;
    /** Moves glyph `start` to `end - 1`, shifting the glyphs between back by one. */
    rotateLeft(start: number, end: number): void;
    /** Moves glyph `end - 1` to `start`, shifting the glyphs between forward by one. */
    rotateRight(start: number, end: number): void;
    /** Reverses the order of grapheme groups, keeping each group's internal order. */
    reverseGraphemes(): void;
    /** Insertion sort of [start, end) by modified combining class, merging moved clusters. */
    sortByCombiningClass(start: number, end: number): void;
    clearOutput(): void;
    clearPositions(): void;
    sync(): boolean;
    private makeRoomFor;
    private copyToOut;
    private copyOutToOut;
    nextGlyph(): void;
    nextGlyphs(n: number): void;
    /** Copies the current glyph to the output without consuming it. */
    copyGlyph(): void;
    skipGlyph(): void;
    /** Replaces the current glyph with `glyph`, keeping its other properties. */
    replaceGlyph(glyph: number): void;
    /** Replaces `numIn` input glyphs with `numOut` glyphs that keep the first one's properties. */
    replaceGlyphs(numIn: number, numOut: number, glyphs: ArrayLike<number>): void;
    /** Replaces the next two input glyphs with one that keeps the first one's properties. */
    replaceTwoWithOne(glyph: number): void;
    /** Emits `glyph` with the current glyph's properties without consuming input. */
    outputGlyph(glyph: number): void;
    /** Emits a new glyph; the caller fills in var2 through `initOutUnicodeProps`. */
    outputInfo(glyph: number, mask: number, cluster: number): void;
    moveTo(i: number): boolean;
    private shiftForward;
    setMasks(value: number, mask: number, clusterStart: number, clusterEnd: number): void;
    private isMonotone;
    private isGraphemes;
    mergeClusters(start: number, end: number): void;
    mergeGraphemeClusters(start: number, end: number): void;
    private mergeClustersImpl;
    mergeOutClusters(start: number, end: number): void;
    mergeOutGraphemeClusters(start: number, end: number): void;
    private mergeOutClustersImpl;
    private setCluster;
    private setOutCluster;
    /** Drops the current glyph, merging its cluster into a neighbour. */
    deleteGlyph(): void;
    /** Removes default ignorables in place (after positioning). */
    deleteDefaultIgnorables(): void;
    /** Removes glyphs AAT morx deleted, in place (hb_aat_layout_remove_deleted_glyphs). */
    deleteAatDeleted(): void;
    private deleteInPlace;
    unsafeToBreak(start?: number, end?: number): void;
    unsafeToConcat(start?: number, end?: number): void;
    safeToInsertTatweel(start?: number, end?: number): void;
    unsafeToBreakFromOutbuffer(start?: number, end?: number): void;
    unsafeToConcatFromOutbuffer(start?: number, end?: number): void;
    private setGlyphFlags;
    private minCluster;
    private flagOutsideCluster;
    /** Recomputes the digest from the current glyphs. */
    updateDigest(): void;
}
