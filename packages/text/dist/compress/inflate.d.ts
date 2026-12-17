/** Inflates a zlib stream (`zlib` true) or a raw DEFLATE stream; it must fill `out` exactly. */
export declare function inflateInto(data: Uint8Array, out: Uint8Array, zlib: boolean, format?: string): void;
