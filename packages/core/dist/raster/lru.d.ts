export interface CacheEntry {
    readonly hash: number;
    /** Set when the entry left the table, and what was kept of it cannot be used. */
    evicted: boolean;
    sizeBytes: number;
    nextInBucket: CacheEntry | null;
    lruPrev: CacheEntry | null;
    lruNext: CacheEntry | null;
}
export declare class CacheTable<T extends CacheEntry> {
    private static readonly INITIAL_BUCKETS;
    private buckets;
    private mask;
    private count;
    private head;
    private tail;
    totalBytes: number;
    /** Called with each entry `cut` drops, after it left the table. */
    onEvict: ((e: T) => void) | null;
    /**
     * First entry of the bucket for `hash`; follow nextInBucket for the rest. The chain also holds
     * entries with other hashes, so callers skip those before comparing keys.
     *
     * @frameLoop
     */
    bucket(hash: number): T | null;
    /** Adds a new entry as the most recently used. @frameLoop */
    insert(e: T): void;
    /** Sets the size of an entry that was inserted before its size was known. @frameLoop */
    resize(e: T, bytes: number): void;
    /** Marks `e` as most recently used. @frameLoop */
    touch(e: T): void;
    /** ass_cache_cut: drops least recently used entries until the table fits. @frameLoop */
    cut(maxBytes: number): void;
    clear(): void;
    /** @frameLoop */
    private append;
    /** @frameLoop */
    private unlink;
    /** Doubles the buckets; rare, so the allocation stays out of the lint. @frameLoop */
    private grow;
    /** @frameLoop */
    private removeFromBucket;
}
