export type NativeFormat = 'deflate' | 'deflate-raw' | 'brotli';
/** True when DecompressionStream accepts the format; probed once per format. */
export declare function hasNativeDecompression(format: NativeFormat): boolean;
/** Decompresses into `out`, which the stream must fill exactly. */
export declare function nativeDecompressInto(format: NativeFormat, data: Uint8Array, out: Uint8Array): Promise<void>;
