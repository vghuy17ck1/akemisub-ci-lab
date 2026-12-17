/** Centered interval tree over `[start, end)` ranges, built once, queried in O(log N + K). */
export class TimeIndex {
    /** Number of indexed ranges, empty ranges excluded. */
    size;
    /** Most ranges active at one instant. Size query buffers with it. */
    maxActive;
    starts;
    ends;
    centers;
    left;
    right;
    offsets;
    counts;
    byStart;
    byEnd;
    /** Ids are the array positions. Ranges with `end <= start` or NaN bounds are never active. */
    constructor(starts, ends) {
        if (starts.length !== ends.length) {
            throw new RangeError('starts and ends must have the same length');
        }
        this.starts = starts;
        this.ends = ends;
        const ids = [];
        for (let i = 0; i < starts.length; i++) {
            if (ends[i] > starts[i])
                ids.push(i);
        }
        this.size = ids.length;
        ids.sort((a, b) => starts[a] - starts[b] || a - b);
        const nodes = [];
        const build = (sorted) => {
            if (sorted.length === 0)
                return -1;
            const center = starts[sorted[sorted.length >> 1]];
            const lower = [];
            const upper = [];
            const members = [];
            for (const id of sorted) {
                if (ends[id] <= center)
                    lower.push(id);
                else if (starts[id] > center)
                    upper.push(id);
                else
                    members.push(id);
            }
            const index = nodes.length;
            nodes.push({ center, members, left: -1, right: -1 });
            const node = nodes[index];
            node.left = build(lower);
            node.right = build(upper);
            return index;
        };
        build(ids);
        const count = nodes.length;
        this.centers = new Float64Array(count);
        this.left = new Int32Array(count);
        this.right = new Int32Array(count);
        this.offsets = new Int32Array(count);
        this.counts = new Int32Array(count);
        this.byStart = new Int32Array(ids.length);
        this.byEnd = new Int32Array(ids.length);
        let offset = 0;
        for (let i = 0; i < count; i++) {
            const node = nodes[i];
            this.centers[i] = node.center;
            this.left[i] = node.left;
            this.right[i] = node.right;
            this.offsets[i] = offset;
            this.counts[i] = node.members.length;
            const byEnd = node.members.slice().sort((a, b) => ends[b] - ends[a]);
            for (let k = 0; k < node.members.length; k++) {
                this.byStart[offset + k] = node.members[k];
                this.byEnd[offset + k] = byEnd[k];
            }
            offset += node.members.length;
        }
        this.maxActive = maxOverlap(ids, starts, ends);
    }
    /** Ranks ids by `(primary[id], secondary[id], id)` for `queryRanked`. Built once at load. */
    static rankBy(primary, secondary) {
        const ids = Array.from({ length: primary.length }, (_, i) => i);
        ids.sort((a, b) => primary[a] - primary[b] ||
            secondary[a] - secondary[b] ||
            a - b);
        const rank = new Int32Array(primary.length);
        for (let r = 0; r < ids.length; r++)
            rank[ids[r]] = r;
        return rank;
    }
    /** Writes ids active at `time` into `out`, ascending, and returns the count. */
    /** @frameLoop */
    query(time, out) {
        const n = this.collect(time, out);
        sortIds(out, n, null);
        return n;
    }
    /** Writes ids active at `time` into `out` ordered by `rank[id]`, and returns the count. */
    /** @frameLoop */
    queryRanked(time, rank, out) {
        const n = this.collect(time, out);
        // a bit per rank and a scan in rank order beats a heap sort once many events are active
        const words = (rank.length + 31) >>> 5;
        if (n > 64 && words < n * 8) {
            this.sortByMarks(out, n, rank, words);
            return n;
        }
        sortIds(out, n, rank);
        return n;
    }
    marks = new Uint32Array(0);
    markedRank = null;
    idOfRank = new Int32Array(0);
    /** @frameLoop */
    sortByMarks(ids, n, rank, words) {
        if (this.markedRank !== rank) {
            // frame-loop-ignore: built once per rank table
            this.marks = new Uint32Array(words);
            // frame-loop-ignore: as above
            this.idOfRank = new Int32Array(rank.length);
            for (let id = 0; id < rank.length; id++)
                this.idOfRank[rank[id]] = id;
            this.markedRank = rank;
        }
        const marks = this.marks;
        for (let i = 0; i < n; i++) {
            const r = rank[ids[i]];
            marks[r >>> 5] = marks[r >>> 5] | (1 << (r & 31));
        }
        let out = 0;
        for (let w = 0; w < words && out < n; w++) {
            let bits = marks[w];
            if (bits === 0)
                continue;
            marks[w] = 0;
            while (bits !== 0) {
                const low = bits & -bits;
                ids[out++] = this.idOfRank[(w << 5) + (31 - Math.clz32(low))];
                bits ^= low;
            }
        }
    }
    /** @frameLoop */
    collect(time, out) {
        if (this.size === 0 || Number.isNaN(time))
            return 0;
        const capacity = out.length;
        let n = 0;
        let node = 0;
        while (node >= 0) {
            const offset = this.offsets[node];
            const end = offset + this.counts[node];
            if (time < this.centers[node]) {
                for (let k = offset; k < end; k++) {
                    const id = this.byStart[k];
                    if (this.starts[id] > time)
                        break;
                    if (n < capacity)
                        out[n++] = id;
                }
                node = this.left[node];
            }
            else {
                for (let k = offset; k < end; k++) {
                    const id = this.byEnd[k];
                    if (this.ends[id] <= time)
                        break;
                    if (n < capacity)
                        out[n++] = id;
                }
                node = this.right[node];
            }
        }
        return n;
    }
}
/** In-place heapsort of `ids[0..n)` by `rank[id]`, or by id when `rank` is null. */
/** @frameLoop */
function sortIds(ids, n, rank) {
    for (let i = (n >> 1) - 1; i >= 0; i--)
        siftDown(ids, i, n, rank);
    for (let last = n - 1; last > 0; last--) {
        const top = ids[0];
        ids[0] = ids[last];
        ids[last] = top;
        siftDown(ids, 0, last, rank);
    }
}
/** @frameLoop */
function siftDown(ids, root, n, rank) {
    const id = ids[root];
    const key = rank === null ? id : rank[id];
    let i = root;
    while (true) {
        let child = 2 * i + 1;
        if (child >= n)
            break;
        let childId = ids[child];
        let childKey = rank === null ? childId : rank[childId];
        if (child + 1 < n) {
            const rightId = ids[child + 1];
            const rightKey = rank === null ? rightId : rank[rightId];
            if (rightKey > childKey) {
                child++;
                childId = rightId;
                childKey = rightKey;
            }
        }
        if (childKey <= key)
            break;
        ids[i] = childId;
        i = child;
    }
    ids[i] = id;
}
function maxOverlap(sortedByStart, starts, ends) {
    const endTimes = sortedByStart.map((id) => ends[id]).sort((a, b) => a - b);
    let max = 0;
    let active = 0;
    let e = 0;
    for (const id of sortedByStart) {
        const start = starts[id];
        while (e < endTimes.length && endTimes[e] <= start) {
            e++;
            active--;
        }
        active++;
        if (active > max)
            max = active;
    }
    return max;
}
