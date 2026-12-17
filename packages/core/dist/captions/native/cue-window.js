export class CueWindow {
    starts;
    ends;
    // Largest end among the cues up to each index, so the first cue that can still matter is found by search
    maxEnds;
    behind;
    ahead;
    batch;
    held = new Set();
    anchor = Number.NaN;
    pending = false;
    /** `cues` must be sorted by start time. */
    constructor(cues, options = {}) {
        this.behind = options.behindSeconds ?? 10;
        this.ahead = options.aheadSeconds ?? 60;
        this.batch = options.batchSize ?? 200;
        this.starts = new Float64Array(cues.length);
        this.ends = new Float64Array(cues.length);
        this.maxEnds = new Float64Array(cues.length);
        let max = Number.NEGATIVE_INFINITY;
        for (let i = 0; i < cues.length; i++) {
            const cue = cues[i];
            this.starts[i] = cue.start;
            this.ends[i] = cue.end;
            max = Math.max(max, cue.end);
            this.maxEnds[i] = max;
        }
    }
    /** The indexes the track holds now. */
    get heldCount() {
        return this.held.size;
    }
    has(index) {
        return this.held.has(index);
    }
    /** True when the time left the middle of the window, or a step is still due. */
    needsStep(time) {
        if (this.pending || Number.isNaN(this.anchor))
            return true;
        return Math.abs(time - this.anchor) > Math.min(this.behind, this.ahead) / 2;
    }
    /** The caller emptied the track. */
    clear() {
        this.held.clear();
        this.anchor = Number.NaN;
        this.pending = false;
    }
    step(time) {
        this.anchor = time;
        const low = time - this.behind;
        const high = time + this.ahead;
        const first = this.firstIndex(this.maxEnds, low);
        const last = this.firstIndexAfter(this.starts, high);
        const now = Math.max(first, Math.min(last, this.firstIndex(this.starts, time)));
        const remove = [];
        let removeCut = false;
        for (const index of this.held) {
            if (index >= first && index < last && this.ends[index] >= low)
                continue;
            if (remove.length >= this.batch) {
                removeCut = true;
                break;
            }
            remove.push(index);
        }
        for (const index of remove)
            this.held.delete(index);
        const add = [];
        let addCut = false;
        const consider = (index) => {
            if (this.held.has(index) || this.ends[index] < low)
                return true;
            if (add.length >= this.batch) {
                addCut = true;
                return false;
            }
            add.push(index);
            this.held.add(index);
            return true;
        };
        // Cues showing now first, then the ones ahead, then what is left of the past
        for (let i = now - 1; i >= first; i--) {
            if (this.ends[i] >= time && !consider(i))
                break;
        }
        for (let i = now; i < last && !addCut; i++)
            consider(i);
        for (let i = now - 1; i >= first && !addCut; i--) {
            if (this.ends[i] < time)
                consider(i);
        }
        this.pending = addCut || removeCut;
        return { add, remove, done: !this.pending };
    }
    // First index whose value is at least `value`, in an array that does not decrease
    firstIndex(values, value) {
        let lo = 0;
        let hi = values.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (values[mid] < value)
                lo = mid + 1;
            else
                hi = mid;
        }
        return lo;
    }
    // First index whose value is above `value`
    firstIndexAfter(values, value) {
        let lo = 0;
        let hi = values.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (values[mid] <= value)
                lo = mid + 1;
            else
                hi = mid;
        }
        return lo;
    }
}
