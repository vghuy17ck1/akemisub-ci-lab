export type FetchLike = (url: string) => Promise<Response>;
export interface FontFetcherOptions {
    /** Parallel downloads. Default 4. */
    readonly concurrency?: number;
    readonly fetch?: FetchLike;
    /** Cache Storage name. Catalog URLs are content-hashed, so cached files never go stale. */
    readonly cacheName?: string;
}
export declare class FontFetcher {
    private readonly concurrency;
    private readonly fetcher;
    private readonly cacheName;
    private readonly queue;
    private readonly jobs;
    private active;
    constructor(options?: FontFetcherOptions);
    /**
     * Downloads a file. Lower priority values start first (the engine passes the time in ms the
     * font is first needed). A URL already queued or loading is shared, at the lower priority.
     */
    load(url: string, priority?: number, expectedSize?: number): Promise<Uint8Array>;
    private pump;
    private download;
}
