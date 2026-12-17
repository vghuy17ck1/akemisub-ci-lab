// Font file downloads: a priority queue with a concurrency limit and optional Cache Storage.
import { AkemiSubError } from '../errors/akemisub-error.js';
export class FontFetcher {
    concurrency;
    fetcher;
    cacheName;
    queue = [];
    jobs = new Map();
    active = 0;
    constructor(options = {}) {
        this.concurrency = Math.max(1, options.concurrency ?? 4);
        this.fetcher = options.fetch ?? ((url) => fetch(url));
        this.cacheName = options.cacheName;
    }
    /**
     * Downloads a file. Lower priority values start first (the engine passes the time in ms the
     * font is first needed). A URL already queued or loading is shared, at the lower priority.
     */
    load(url, priority = 0, expectedSize) {
        const existing = this.jobs.get(url);
        if (existing) {
            existing.priority = Math.min(existing.priority, priority);
            return existing.promise;
        }
        let resolve;
        let reject;
        const promise = new Promise((res, rej) => {
            resolve = res;
            reject = rej;
        });
        const job = { url, expectedSize, priority, promise, resolve, reject };
        this.jobs.set(url, job);
        this.queue.push(job);
        this.pump();
        return promise.finally(() => this.jobs.delete(url));
    }
    pump() {
        while (this.active < this.concurrency && this.queue.length > 0) {
            let best = 0;
            for (let i = 1; i < this.queue.length; i++) {
                if (this.queue[i].priority < this.queue[best].priority)
                    best = i;
            }
            const job = this.queue.splice(best, 1)[0];
            this.active++;
            this.download(job.url, job.expectedSize)
                .then(job.resolve, job.reject)
                .finally(() => {
                this.active--;
                this.pump();
            });
        }
    }
    async download(url, expectedSize) {
        const cache = this.cacheName !== undefined && typeof caches !== 'undefined'
            ? await caches.open(this.cacheName).catch(() => undefined)
            : undefined;
        let response = await cache?.match(url).catch(() => undefined);
        const cached = response !== undefined;
        if (!response) {
            try {
                response = await this.fetcher(url);
            }
            catch (cause) {
                throw new AkemiSubError('font-load-failed', `${url}: fetch failed`, {
                    cause,
                    details: { url },
                });
            }
        }
        if (!response.ok) {
            throw new AkemiSubError('font-load-failed', `${url}: HTTP ${response.status}`, {
                details: { url, status: response.status },
            });
        }
        if (cache && !cached)
            await cache.put(url, response.clone()).catch(() => undefined);
        const data = new Uint8Array(await response.arrayBuffer());
        if (expectedSize !== undefined && data.length !== expectedSize) {
            throw new AkemiSubError('font-load-failed', `${url}: ${data.length} bytes, index says ${expectedSize}`, {
                details: { url, size: data.length, expectedSize },
            });
        }
        return data;
    }
}
