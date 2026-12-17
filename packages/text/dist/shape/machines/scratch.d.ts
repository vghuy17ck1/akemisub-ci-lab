/** How far a machine reads past its last match before it starts remembering visited states. */
export declare const MAX_SYLLABLE_LOOKAHEAD = 64;
/**
 * Reusable buffers of one machine run. The look-ahead memo cuts a re-scan the machine already did
 * on a long run of joiners, and is filled only once a scan passes MAX_SYLLABLE_LOOKAHEAD.
 */
export declare class SyllableScratch {
    /** Used by the USE machine: 1 for each category position it scans. */
    included: Uint8Array<ArrayBuffer>;
    private seenState;
    private seenStart;
    private active;
    private length;
    /**
     * Starts a machine run over `length` categories.
     *
     * @frameLoop
     */
    begin(length: number): void;
    /**
     * True when an earlier token already scanned through `(p, cs)` without matching, so the machine
     * can fall back to its last match. Otherwise records the visit.
     *
     * @frameLoop
     */
    isDoomedRevisit(p: number, ts: number, cs: number): boolean;
    /** Makes `included` at least `length` long. */
    ensureIncluded(length: number): void;
    private ensureMemo;
}
/**
 * Writes `(serial << 4) | kind` to `syllables[start..end)` and returns the next serial, which
 * wraps from 15 to 1.
 *
 * @frameLoop
 */
export declare function markSyllable(syllables: Uint8Array, length: number, start: number, end: number, serial: number, kind: number): number;
