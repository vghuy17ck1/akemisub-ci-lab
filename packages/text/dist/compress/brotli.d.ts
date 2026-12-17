/** Decodes a Brotli stream; it must fill `out` exactly. Trailing input bytes are ignored. */
export declare function brotliDecodeInto(data: Uint8Array, out: Uint8Array): void;
/**
 * `brotliDecodeInto` that awaits `pause` between metablocks once `pauseMs` of work has passed, so
 * a large stream does not hold the thread for the whole decode.
 */
export declare function brotliDecodeIntoPausing(data: Uint8Array, out: Uint8Array, pause: () => Promise<void>, pauseMs: number): Promise<void>;
/** The inflated RFC 7932 static dictionary. */
export declare function brotliDictionary(): Uint8Array;
