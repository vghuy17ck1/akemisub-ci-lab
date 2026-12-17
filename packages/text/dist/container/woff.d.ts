/** Inflates one zlib-compressed table into `out`. */
export type ZlibDecoder = (data: Uint8Array, out: Uint8Array) => Promise<void> | void;
export declare function decodeWoff(data: Uint8Array, inflate: ZlibDecoder): Promise<Uint8Array>;
