import { FontFile, type FontFileOptions } from './sfnt.js';
import type { Woff2Kernel } from './woff2-kernel.js';
export interface LoadFontOptions extends FontFileOptions {
    /** Use DecompressionStream when the runtime supports the format. Default true. */
    readonly native?: boolean;
    /** A WebAssembly decoder for WOFF2. The TypeScript one runs for what it does not do. */
    readonly woff2Kernel?: Woff2Kernel;
    /**
     * Leave the glyphs of a WOFF2 font packed and rebuild each on its first use. The result is then
     * for `parseFontFile` of this package only, not a font file: `Face.sfntData` gives that.
     */
    readonly lazyGlyf?: boolean;
}
/** Parses a TrueType, OpenType, TTC, WOFF or WOFF2 file. */
export declare function loadFontFile(data: Uint8Array, options?: LoadFontOptions): Promise<FontFile>;
/** Returns the sfnt or TTC bytes of a font file; WOFF and WOFF2 are decoded, others returned as is. */
export declare function decodeFontContainer(data: Uint8Array, options?: LoadFontOptions): Promise<Uint8Array>;
