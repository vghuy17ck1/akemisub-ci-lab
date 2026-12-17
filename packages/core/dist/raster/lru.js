// Hash buckets with a byte-bounded LRU for the bitmap and composite caches, like libass
// ass_cache_get and ass_cache_cut. Callers hash and compare keys themselves.
export class CacheTable {
    static INITIAL_BUCKETS = 16384;
    buckets = new Array(CacheTable.INITIAL_BUCKETS).fill(null);
    mask = CacheTable.INITIAL_BUCKETS - 1;
    count = 0;
    head = null;
    tail = null;
    totalBytes = 0;
    /** Called with each entry `cut` drops, after it left the table. */
    onEvict = null;
    /**
     * First entry of the bucket for `hash`; follow nextInBucket for the rest. The chain also holds
     * entries with other hashes, so callers skip those before comparing keys.
     *
     * @frameLoop
     */
    bucket(hash) {
        return this.buckets[hash & this.mask];
    }
    /** Adds a new entry as the most recently used. @frameLoop */
    insert(e) {
        if (this.count >= 2 * this.buckets.length)
            this.grow();
        const slot = e.hash & this.mask;
        e.nextInBucket = this.buckets[slot];
        this.buckets[slot] = e;
        this.count++;
        this.append(e);
    }
    /** Sets the size of an entry that was inserted before its size was known. @frameLoop */
    resize(e, bytes) {
        this.totalBytes += bytes - e.sizeBytes;
        e.sizeBytes = bytes;
    }
    /** Marks `e` as most recently used. @frameLoop */
    touch(e) {
        if (this.tail === e)
            return;
        this.unlink(e);
        this.append(e);
    }
    /** ass_cache_cut: drops least recently used entries until the table fits. @frameLoop */
    cut(maxBytes) {
        while (this.totalBytes > maxBytes && this.head) {
            const e = this.head;
            this.unlink(e);
            this.removeFromBucket(e);
            e.evicted = true;
            // frame-loop-ignore: hands the evicted buffers to the pool
            this.onEvict?.(e);
        }
    }
    clear() {
        this.buckets.fill(null);
        this.count = 0;
        this.head = null;
        this.tail = null;
        this.totalBytes = 0;
    }
    /** @frameLoop */
    append(e) {
        e.lruPrev = this.tail;
        e.lruNext = null;
        if (this.tail)
            this.tail.lruNext = e;
        else
            this.head = e;
        this.tail = e;
        this.totalBytes += e.sizeBytes;
    }
    /** @frameLoop */
    unlink(e) {
        const prev = e.lruPrev;
        const next = e.lruNext;
        if (prev)
            prev.lruNext = next;
        else
            this.head = next;
        if (next)
            next.lruPrev = prev;
        else
            this.tail = prev;
        e.lruPrev = null;
        e.lruNext = null;
        this.totalBytes -= e.sizeBytes;
    }
    /** Doubles the buckets; rare, so the allocation stays out of the lint. @frameLoop */
    grow() {
        const old = this.buckets;
        // frame-loop-ignore: the table doubles when it holds twice as many entries as buckets
        const next = new Array(old.length * 2).fill(null);
        const mask = next.length - 1;
        for (let i = 0; i < old.length; i++) {
            let e = old[i];
            while (e) {
                const after = e.nextInBucket;
                const slot = e.hash & mask;
                e.nextInBucket = next[slot];
                next[slot] = e;
                e = after;
            }
        }
        this.buckets = next;
        this.mask = mask;
    }
    /** @frameLoop */
    removeFromBucket(e) {
        const slot = e.hash & this.mask;
        const first = this.buckets[slot];
        if (first === e) {
            this.buckets[slot] = e.nextInBucket;
            this.count--;
            return;
        }
        for (let p = first; p; p = p.nextInBucket) {
            if (p.nextInBucket === e) {
                p.nextInBucket = e.nextInBucket;
                this.count--;
                return;
            }
        }
    }
}
