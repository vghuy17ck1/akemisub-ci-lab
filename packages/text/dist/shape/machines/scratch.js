// Shared helpers of the syllable machines. Ported from HarfRust (e55117d) ot/layout.rs
// (SyllableLookaheadMemo) and the found_syllable function of each *_machine.rs.
/** How far a machine reads past its last match before it starts remembering visited states. */
export const MAX_SYLLABLE_LOOKAHEAD = 64;
/**
 * Reusable buffers of one machine run. The look-ahead memo cuts a re-scan the machine already did
 * on a long run of joiners, and is filled only once a scan passes MAX_SYLLABLE_LOOKAHEAD.
 */
export class SyllableScratch {
    /** Used by the USE machine: 1 for each category position it scans. */
    included = new Uint8Array(0);
    seenState = new Int32Array(0);
    seenStart = new Int32Array(0);
    active = false;
    length = 0;
    /**
     * Starts a machine run over `length` categories.
     *
     * @frameLoop
     */
    begin(length) {
        this.active = false;
        this.length = length;
    }
    /**
     * True when an earlier token already scanned through `(p, cs)` without matching, so the machine
     * can fall back to its last match. Otherwise records the visit.
     *
     * @frameLoop
     */
    isDoomedRevisit(p, ts, cs) {
        if (!this.active) {
            // frame-loop-ignore: the memo grows only for a scan past the look-ahead limit
            this.ensureMemo();
            this.seenState.fill(-1, 0, this.length);
            this.active = true;
        }
        if (p >= this.length)
            return false;
        if (this.seenState[p] === cs && this.seenStart[p] < ts)
            return true;
        this.seenState[p] = cs;
        this.seenStart[p] = ts;
        return false;
    }
    /** Makes `included` at least `length` long. */
    ensureIncluded(length) {
        if (this.included.length < length)
            this.included = new Uint8Array(length);
    }
    ensureMemo() {
        if (this.seenState.length < this.length) {
            this.seenState = new Int32Array(this.length);
            this.seenStart = new Int32Array(this.length);
        }
    }
}
/**
 * Writes `(serial << 4) | kind` to `syllables[start..end)` and returns the next serial, which
 * wraps from 15 to 1.
 *
 * @frameLoop
 */
export function markSyllable(syllables, length, start, end, serial, kind) {
    if (start <= end && end <= length) {
        const value = (serial << 4) | kind;
        for (let i = start; i < end; i++)
            syllables[i] = value;
    }
    return serial === 15 ? 1 : serial + 1;
}
