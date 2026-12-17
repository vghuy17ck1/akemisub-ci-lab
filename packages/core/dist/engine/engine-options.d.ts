import type { StyleOverride } from '../ass/tags/style-override.js';
import type { AssCueOptions } from '../captions/native/ass-to-cues.js';
import type { NativeFallbackOptions } from '../captions/native/native-fallback.js';
import { type FallbackEntry } from '../fonts/index.js';
import type { VideoHost } from '../host/video-host.js';
import type { KernelSource, WorkerKernelInit } from '../kernels/kernel-types.js';
import { type CacheLimits } from '../raster/cache-limits.js';
import type { ColorSpace } from '../render/color-matrix.js';
import type { BackendType } from '../render/frame-payload.js';
import { type RendererFeatures, type RendererMargins } from '../render/renderer-settings.js';
import type { FontWorkerHandle } from '../worker/font-port.js';
import type { WorkerSettingsUpdate } from '../worker/protocol.js';
import type { RasterWorkerHandle } from '../worker/raster-port.js';
import type { WorkerLike } from '../worker/worker-client.js';
export type EngineBackend = 'auto' | BackendType;
/** The look of SRT and WebVTT captions. Used by the caption renderer (M17); ASS ignores it. */
export interface CaptionUserStyle {
    readonly fontScale?: number;
    readonly fontFamily?: string;
    readonly color?: string;
    readonly opacity?: number;
    readonly backgroundColor?: string;
    readonly backgroundOpacity?: number;
    readonly windowColor?: string;
    readonly edge?: 'none' | 'raised' | 'depressed' | 'uniform' | 'drop-shadow';
}
/** Settings that can be given at creation or changed later with `setOptions`. */
export interface EngineSettings {
    /** Added to the video time, in ms. Positive shows events earlier. */
    readonly timeOffset?: number;
    readonly fontScale?: number;
    readonly margins?: RendererMargins;
    readonly useMargins?: boolean;
    readonly linePosition?: number;
    /**
     * CSS pixels kept free at the bottom of the picture, for a control bar. Lines that are not
     * positioned move up by it: bottom aligned ASS events and SRT and WebVTT cues with `line: auto`.
     * Positioned ASS events and cues with a `line` stay where they are. Default 0.
     */
    readonly bottomInset?: number;
    readonly pixelAspect?: number;
    readonly features?: RendererFeatures;
    readonly styleOverride?: StyleOverride;
    readonly cacheLimits?: CacheLimits;
    /** Language for CJK fallback, like 'ja'. undefined goes back to the header and the text. */
    readonly language?: string | undefined;
    /** Colors of the video, to convert the script's YCbCr Matrix to. null turns it off. */
    readonly colorMatrix?: ColorSpace | null;
    /** Tried when a requested family has no match. null removes it. */
    readonly defaultFamily?: string | null;
    readonly fallbackFamilies?: readonly (string | FallbackEntry)[];
    readonly userStyle?: CaptionUserStyle;
    /**
     * Show subtitles in the black bars around the picture, like libass with `ass_set_use_margins`.
     * ASS: the canvas covers the whole container, and the bars are margins on top of `margins`, so
     * positioned events stay on the picture. SRT and WebVTT: the cues are laid out over the whole
     * container. The text size follows the picture. Default false.
     */
    readonly useBlackBars?: boolean;
}
/** A font file: a URL, or bytes with a name for events. */
export type EngineFontSource = string | URL | {
    readonly name: string;
    readonly data: ArrayBuffer | Uint8Array;
};
export interface FontSources {
    /** Font files, added to those already loaded. URLs load in the worker. */
    readonly fonts?: readonly EngineFontSource[];
    /** Name to URL, fetched when a script asks for the name. */
    readonly lazyFonts?: Readonly<Record<string, string | URL>>;
    /** URL of a catalog `index.json` made by `@akemisub/font-index`. Replaces an earlier catalog. */
    readonly catalog?: string | URL;
}
export interface EngineOptions extends EngineSettings {
    /** The video. Not needed with `host`. */
    readonly video?: HTMLVideoElement;
    /** Holds the subtitle canvas. It should be positioned (not `position: static`). Not needed with `host`. */
    readonly container?: HTMLElement;
    /**
     * A host to share with other subtitle layers. The engine leaves it running on destroy.
     * `maxRenderHeight` and `targetFps` are then the host's own.
     */
    readonly host?: VideoHost;
    /** Most subtitle frames per second while playing. Default: every presented video frame. */
    readonly targetFps?: number;
    /**
     * The render tier. Default `auto`: the best one that works. With `auto` or `webgpu`, WebGL2 draws
     * the first frames while WebGPU starts, so `create` resolves before the tier is known:
     * `stats().backend` is undefined until the `backend-selected` event.
     */
    readonly backend?: EngineBackend;
    readonly fonts?: FontSources;
    /** Use fonts installed on the device (Local Font Access). Opt-in, it can show a permission prompt. */
    readonly localFonts?: boolean;
    /**
     * Read font files exactly as FreeType does, so the output matches libass. Default false: a
     * damaged font libass cannot use, such as a UVN font whose maxp table runs past the end of the
     * file, is used anyway and reported with `font-warning`.
     */
    readonly strictFonts?: boolean;
    /** Largest subtitle source in bytes. Default unlimited. */
    readonly maxSubtitleBytes?: number;
    /** Most events in a track. Default unlimited. */
    readonly maxEvents?: number;
    /** URL of the worker module. Default: the module beside the engine, for bundlers to find. */
    readonly workerUrl?: string | URL;
    /** Makes the worker, instead of `workerUrl`. For tests and custom hosting. */
    readonly createWorker?: () => WorkerLike;
    /**
     * Raster workers that scan convert glyphs and build masks beside the layout worker. 0 makes
     * every mask in the layout worker. `'auto'` (the default) probes the device and picks a count.
     */
    readonly rasterWorkers?: 'auto' | number;
    /**
     * @internal Let the WebGPU device filter the masks (blur, `\be`, outline fixes, shadow). Default:
     * on when there are no raster workers, off otherwise, which measured faster.
     */
    readonly gpuFilters?: boolean;
    /** URL of the raster worker module. Default: the module beside the engine, for bundlers to find. */
    readonly rasterWorkerUrl?: string | URL;
    /**
     * Makes one raster worker, for apps whose bundler does not find `rasterWorkerUrl`, like the
     * Angular CLI. Make it from a module that imports `@akemisub/core/raster-worker`, with the form
     * your bundler knows: `new Worker(new URL('./raster.worker', import.meta.url), { type: 'module' })`.
     * The engine makes as many as `rasterWorkers` gives once the layout worker is idle after start,
     * and stops them with it. Until they are ready, and when this throws, the layout worker makes
     * every mask and the engine emits an `error` event. It wins over `rasterWorkerUrl`.
     */
    readonly createRasterWorker?: () => RasterWorkerHandle;
    /**
     * URL of the font worker module, which unpacks WOFF and WOFF2 files, those given to `create`
     * while the worker starts. Default: the module beside the engine, unless `workerUrl` or `createWorker`
     * is set, and then the worker unpacks them itself.
     */
    readonly fontWorkerUrl?: string | URL;
    /**
     * Makes the font worker, for apps whose bundler does not find `fontWorkerUrl`. Make it from a
     * module that imports `@akemisub/core/font-worker`. It wins over `fontWorkerUrl`.
     */
    readonly createFontWorker?: () => FontWorkerHandle;
    /**
     * WebAssembly kernels that speed up the ASS renderer, like `wasmAssSource()` of
     * `@akemisub/wasm-ass`. Each worker compiles them once, off the page. Where that fails (no
     * WebAssembly, a CSP without `'wasm-unsafe-eval'`) the TypeScript code runs with the same
     * output, and `stats().kernels` says why. Unset: no kernels.
     */
    readonly wasmKernels?: KernelSource;
    /**
     * The browser's own captions where the overlay cannot be seen (iOS native fullscreen,
     * Picture-in-Picture, AirPlay). Default on. `false` turns it off. Chromium's Document
     * Picture-in-Picture keeps the overlay, so it needs no fallback.
     */
    readonly nativeFallback?: boolean | EngineNativeFallbackOptions;
    /**
     * Tallest canvas in device pixels. A video that would need a taller one is drawn smaller and
     * scaled up by CSS, which saves memory and time on 4K screens. Default 2160.
     */
    readonly maxRenderHeight?: number;
    /**
     * Runs a short built-in sample through the renderer while the worker is idle after start, so
     * the first seconds of playback run faster. It stops when the first track is loaded or shown.
     * Nothing it draws reaches the page. Default true.
     */
    readonly warmUp?: boolean;
    /** Time between `stats` events while a listener exists, in ms. Default 1000. */
    readonly statsIntervalMs?: number;
    /** A frame that takes longer than this raises `performancewarning`, in ms. Default 50. */
    readonly slowFrameMs?: number;
}
/** Options of the native fallback. */
export interface EngineNativeFallbackOptions extends NativeFallbackOptions {
    /** Which ASS events become native cues. */
    readonly ass?: Omit<AssCueOptions, 'signal' | 'yieldIntervalMs'>;
}
/** Throws `invalid-argument` when `rasterWorkers` is not 'auto' or an integer from 0 to the limit. */
export declare function checkRasterWorkers(value: 'auto' | number | undefined): void;
/** Throws `invalid-argument` for a bad `nativeFallback`. */
export declare function checkNativeFallback(value: boolean | EngineNativeFallbackOptions | undefined): void;
export declare const URL_LIKE: RegExp;
/** Throws `invalid-argument` when `wasmKernels` is not a module URL with the kernel bytes. */
export declare function checkWasmKernels(source: KernelSource | undefined): void;
/** The kernels in the shape of the worker's init message. */
export declare function workerKernels(source: KernelSource): WorkerKernelInit;
/** Throws `invalid-argument` (or `not-supported`) for the first bad value. */
export declare function checkEngineSettings(s: EngineSettings): void;
/** The part of the settings the worker needs, in the shape of its update message. */
export declare function workerUpdate(s: EngineSettings): WorkerSettingsUpdate;
/** An absolute URL, resolved against the page, since the worker resolves against itself. */
export declare function absoluteUrl(url: string | URL): string;
