import { type WasmAssBytes } from './kernels.js';
export * from './blur-kernel.js';
export * from './drawing-kernel.js';
export * from './fill-kernel.js';
export * from './kernels.js';
export * from './mask-kernel.js';
export * from './stroke-kernel.js';
export * from './woff2-kernel.js';
/** Decodes the embedded modules. Each call returns new arrays. */
export declare function wasmAssBytes(): WasmAssBytes;
/**
 * The `wasmKernels` option of the engine: the loader module the workers import, and the bytes they
 * compile. The URL is this package's `kernels.js`. When a bundler does not copy that file, pass
 * the URL where you serve it: `{ ...wasmAssSource(), module: '/assets/kernels.js' }`.
 */
export declare function wasmAssSource(): {
    readonly module: string;
    readonly bytes: WasmAssBytes;
};
