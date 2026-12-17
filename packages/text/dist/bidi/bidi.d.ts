/**
 * Resolves embedding levels (rules P2 to I2) and visual order (L1 and L2) of one paragraph at a
 * time. All buffers are sized once by `ensureCapacity`, so `resolveRange` and `reorderLine` do not
 * allocate. Growing the capacity replaces the arrays, so read them again afterwards.
 *
 * Fill `classes` and `bracket` (with `loadText`, or by hand from Bidi_Class values) before
 * calling `resolveRange`. Libass runs FriBidi once per paragraph and does the same here: the
 * caller splits the text after each BC_B character.
 */
export declare class BidiResolver {
    /** Bidi_Class of each character, BC_* values. */
    classes: Uint8Array<ArrayBuffer>;
    /** Bracket identity from `bidiBracket`, 0 for characters that are not paired brackets. */
    bracket: Int32Array<ArrayBuffer>;
    /** Embedding levels after `resolveRange`. */
    levels: Uint8Array<ArrayBuffer>;
    /** Levels after rule L1 for the line given to `reorderLine`. */
    lineLevels: Uint8Array<ArrayBuffer>;
    /** Level of the last resolved paragraph. */
    paragraphLevel: number;
    private capacity;
    private matchPdi;
    private matchInitiator;
    private compact;
    private kept;
    private keptClass;
    private keptLevel;
    private runStart;
    private runEnd;
    private runCount;
    private runOf;
    private sequence;
    private seqClass;
    private seqOriginal;
    private pairClose;
    private isolateStack;
    private readonly stackLevel;
    private readonly stackOverride;
    private readonly stackIsolate;
    private readonly bracketId;
    private readonly bracketPos;
    constructor(capacity?: number);
    /** Makes room for `length` characters. Existing contents are kept. */
    ensureCapacity(length: number): void;
    /**
     * Reads the Bidi_Class and bracket identity of `length` code points.
     *
     * @frameLoop
     */
    loadText(codePoints: ArrayLike<number>, length: number): void;
    /**
     * Resolves the levels of characters `start` to `end` as one paragraph (BC_B is not treated as a
     * paragraph break here). `direction` is BIDI_LTR, BIDI_RTL or BIDI_AUTO. Brackets are matched
     * (N0) only when `matchBrackets` is set, which libass leaves off by default. Returns the
     * paragraph level and fills `levels`.
     *
     * @frameLoop
     */
    resolveRange(start: number, end: number, direction: number, matchBrackets: boolean): number;
    /**
     * Applies rule L1 to the line `start` to `end` into `lineLevels`, then rule L2: `out[outStart + v]`
     * becomes the character shown at visual position `v`. Characters removed by X9 stay in the map.
     *
     * @frameLoop
     */
    reorderLine(start: number, end: number, paragraphLevel: number, out: Int32Array, outStart: number): void;
    /** @frameLoop */
    private matchIsolates;
    /** @frameLoop */
    private firstStrong;
    /** @frameLoop */
    private resolveExplicit;
    /** @frameLoop */
    private pushKept;
    /** @frameLoop */
    private buildRuns;
    /** @frameLoop */
    private resolveSequences;
    /** @frameLoop */
    private resolveSequence;
    /** @frameLoop */
    private resolveBrackets;
}
