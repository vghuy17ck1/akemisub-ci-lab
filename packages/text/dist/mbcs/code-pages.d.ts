/** Code page per Microsoft cmap encoding ID 2 to 6, or 0. */
export declare function codePageForEncoding(encodingId: number): number;
/** Loads a code page for codePageEncode. */
export declare function loadCodePage(codePage: number): Promise<void>;
/**
 * libass convert_unicode_to_mb: the code page bytes packed big-endian, 0 when the code point has
 * no exact mapping or the page is not loaded.
 */
export declare function codePageEncode(codePage: number, codepoint: number): number;
