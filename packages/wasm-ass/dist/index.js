import { WASM_ASS_ABI_VERSION } from './kernels.js';
import { SCALAR_BASE64, SIMD_BASE64 } from './wasm-bytes.js';
export * from './blur-kernel.js';
export * from './drawing-kernel.js';
export * from './fill-kernel.js';
export * from './kernels.js';
export * from './mask-kernel.js';
export * from './stroke-kernel.js';
export * from './woff2-kernel.js';
function decode(base64) {
    const text = atob(base64);
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++)
        bytes[i] = text.charCodeAt(i);
    return bytes;
}
/** Decodes the embedded modules. Each call returns new arrays. */
export function wasmAssBytes() {
    return {
        abiVersion: WASM_ASS_ABI_VERSION,
        simd: decode(SIMD_BASE64),
        scalar: decode(SCALAR_BASE64),
    };
}
/**
 * The `wasmKernels` option of the engine: the loader module the workers import, and the bytes they
 * compile. The URL is this package's `kernels.js`. When a bundler does not copy that file, pass
 * the URL where you serve it: `{ ...wasmAssSource(), module: '/assets/kernels.js' }`.
 */
export function wasmAssSource() {
    return { module: new URL('./kernels.js', import.meta.url).href, bytes: wasmAssBytes() };
}
