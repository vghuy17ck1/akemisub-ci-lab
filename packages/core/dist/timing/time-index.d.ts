/** Centered interval tree over `[start, end)` ranges, built once, queried in O(log N + K). */
export declare class TimeIndex {
    /** Number of indexed ranges, empty ranges excluded. */
    readonly size: number;
    /** Most ranges active at one instant. Size query buffers with it. */
    readonly maxActive: number;
    private readonly starts;
    private readonly ends;
    private readonly centers;
    private readonly left;
    private readonly right;
    private readonly offsets;
    private readonly counts;
    private readonly byStart;
    private readonly byEnd;
    /** Ids are the array positions. Ranges with `end <= start` or NaN bounds are never active. */
    constructor(starts: Float64Array, ends: Float64Array);
    /** Ranks ids by `(primary[id], secondary[id], id)` for `queryRanked`. Built once at load. */
    static rankBy(primary: Int32Array, secondary: Int32Array): Int32Array;
    /** Writes ids active at `time` into `out`, ascending, and returns the count. */
    /** @frameLoop */
    query(time: number, out: Int32Array): number;
    /** Writes ids active at `time` into `out` ordered by `rank[id]`, and returns the count. */
    /** @frameLoop */
    queryRanked(time: number, rank: Int32Array, out: Int32Array): number;
    private marks;
    private markedRank;
    private idOfRank;
    /** @frameLoop */
    private sortByMarks;
    /** @frameLoop */
    private collect;
}
