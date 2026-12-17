// Loads any supported font file, decoding WOFF and WOFF2 first.
import { hasNativeDecompression, nativeDecompressInto, } from './compress/native.js';
import { decodeWoff } from './container/woff.js';
import { readWoff2Header, reconstructWoff2 } from './container/woff2.js';
import { allocateUnpacked, canUnpack, sealUnpacked } from './container/woff2-unpacked.js';
import { FontError } from './errors.js';
import { detectFormat, FontFile } from './sfnt.js';
/** Parses a TrueType, OpenType, TTC, WOFF or WOFF2 file. */
export async function loadFontFile(data, options = {}) {
    return new FontFile(await decodeFontContainer(data, options), options);
}
/** Returns the sfnt or TTC bytes of a font file; WOFF and WOFF2 are decoded, others returned as is. */
export async function decodeFontContainer(data, options = {}) {
    const native = options.native ?? true;
    const format = detectFormat(data);
    if (format === 'woff') {
        if (native && hasNativeDecompression('deflate')) {
            return decodeWoff(data, (src, out) => nativeDecode('woff', 'deflate', src, out));
        }
        const { inflateInto } = await import('./compress/inflate.js');
        return decodeWoff(data, (src, out) => inflateInto(src, out, true, 'woff'));
    }
    if (format === 'woff2') {
        const header = readWoff2Header(data);
        const compressed = data.subarray(header.compressedOffset, header.compressedOffset + header.compressedLength);
        const unpacked = options.lazyGlyf && canUnpack(header) ? allocateUnpacked(header) : undefined;
        const stream = unpacked?.stream ?? new Uint8Array(header.uncompressedSize);
        const kernel = options.woff2Kernel;
        try {
            if (native && hasNativeDecompression('brotli')) {
                await nativeDecode('woff2', 'brotli', compressed, stream);
            }
            else if (!(await kernel?.brotli(compressed, stream, inflatedDictionary, letThreadWork, PAUSE_MS))) {
                const { brotliDecodeIntoPausing } = await import('./compress/brotli.js');
                await brotliDecodeIntoPausing(compressed, stream, letThreadWork, PAUSE_MS);
            }
            await letThreadWork();
            return unpacked
                ? sealUnpacked(header, unpacked.data)
                : reconstructWoff2(header, stream, kernel);
        }
        finally {
            kernel?.release();
        }
    }
    return data;
}
async function inflatedDictionary() {
    return (await import('./compress/brotli.js')).brotliDictionary();
}
// A large font pauses its decode about this often, so the thread's other work can run, such as
// the browser making a GPU device for this worker.
const PAUSE_MS = 20;
// The package builds without DOM types, so the timer is declared here.
function letThreadWork() {
    const timer = globalThis
        .setTimeout;
    return new Promise((resolve) => (timer ? timer(resolve, 0) : resolve()));
}
async function nativeDecode(table, format, src, out) {
    try {
        await nativeDecompressInto(format, src, out);
    }
    catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause);
        throw new FontError('font-malformed', table, `${format} data: ${message}`, { cause });
    }
}
