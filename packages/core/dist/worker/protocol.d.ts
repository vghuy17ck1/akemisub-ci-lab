import type { FallbackEntry } from '../fonts/index.js';
import type { KernelReport, WorkerKernelInit } from '../kernels/kernel-types.js';
import type { ColorSpace } from '../render/color-matrix.js';
import type { CpuRendererOptions } from '../render/cpu-renderer.js';
import type { BackendType } from '../render/frame-payload.js';
import type { HelperCounts } from './event-dispatcher.js';
/** Changes when a message changes shape. Checked once, in `init` and `ready`. */
export declare const PROTOCOL_VERSION = 2;
/** Renderer settings the worker applies to every track it renders. All are plain data. */
export type WorkerRendererSettings = Pick<CpuRendererOptions, 'tileOrder' | 'cacheLimits' | 'fontScale' | 'margins' | 'useMargins' | 'linePosition' | 'bottomInset' | 'pixelAspect' | 'styleOverride' | 'features' | 'language'>;
/** A font for the worker: a URL, or bytes with a name for events. */
export type WorkerFontInput = string | {
    readonly name: string;
    readonly data: ArrayBuffer;
};
/** What the page posts to the font worker. Every file is answered on `port`. */
export interface ToFontWorker {
    readonly port: MessagePort;
    /** Files of `create`. Their id is their position in the fonts of `init`. */
    readonly fonts: readonly ToFontPort[];
    readonly kernels?: WorkerKernelInit;
}
/** A file for the font worker, also sent on its port by the render worker. */
export interface ToFontPort {
    readonly id: number;
    readonly data: ArrayBuffer;
}
/** The render worker's end of the channel to one font worker, and the files of `init` it has. */
export interface FontLane {
    readonly port: MessagePort;
    readonly ids: readonly number[];
}
export interface FromFontWorker {
    readonly id: number;
    readonly data?: ArrayBuffer;
}
export interface WorkerFontOptions {
    /** URL of a catalog `index.json`. */
    readonly catalogUrl?: string;
    readonly lazyFonts?: Readonly<Record<string, string>>;
    readonly defaultFamily?: string;
    readonly defaultFont?: WorkerFontInput;
    readonly fallbackFamilies?: readonly (string | FallbackEntry)[];
    readonly searchLoadedFonts?: boolean;
    readonly strictFonts?: boolean;
    readonly byteBudget?: number;
    readonly concurrency?: number;
    readonly cacheName?: string;
}
export interface WorkerInit {
    /** Frame size in device pixels. */
    readonly width: number;
    readonly height: number;
    /** Video size, for ScaledBorderAndShadow and LayoutRes. Defaults to the frame. */
    readonly storageWidth?: number;
    readonly storageHeight?: number;
    /** Largest subtitle source, in bytes. Default unlimited. */
    readonly maxSubtitleBytes?: number;
    /** Most events in a track. Default unlimited. */
    readonly maxEvents?: number;
    /** How long a frame waits for font data its events need before it draws with fallbacks, in ms. Default 1500. */
    readonly fontWaitMs?: number;
    /** How far ahead of the playback time font data is fetched, in ms. Default 30 s. */
    readonly prefetchWindowMs?: number;
    readonly fonts?: WorkerFontOptions;
    readonly renderer?: WorkerRendererSettings;
    /** Tier to draw with. Default `auto`: the best one the canvas supports. */
    readonly backend?: 'auto' | BackendType;
    /** Tiers that were lost on an earlier worker, which `auto` skips. */
    readonly exclude?: readonly BackendType[];
    /**
     * @internal Let the device filter the masks when it can (see `FILTER_GPU`). `auto` does the same
     * as true. Default off.
     */
    readonly gpuFilters?: boolean | 'auto';
    /** Raster workers the layout worker starts. 0 or unset makes every mask in the layout worker. */
    readonly rasterWorkers?: number;
    /** @internal Draws events in the raster workers. */
    readonly eventWorkers?: boolean;
    /** @internal Sends `helperCounts` with every drawn frame. */
    readonly helperDebug?: boolean;
    /** URL of the raster worker module. Default: the module beside the worker. */
    readonly rasterWorkerUrl?: string;
    /**
     * The page makes the raster workers: the worker sends `raster-request` and goes on until
     * `raster-ports` arrives, and `raster-stop` ends them. The page makes each from its own
     * `createRasterWorker`, else from `rasterWorkerUrl`, else from the module beside it.
     */
    readonly rasterFromPage?: boolean;
    /** WebAssembly kernels to load once in this worker and in each raster worker. Unset: none. */
    readonly kernels?: WorkerKernelInit;
    /** Colors of the video, to convert the script's YCbCr Matrix to. Unset leaves colors as they are. */
    readonly colorMatrix?: ColorSpace;
    /** Runs a short built-in sample while the worker is idle after start. Default true. */
    readonly warmUp?: boolean;
    /** Let fonts the page can see (Local Font Access) be asked for through `call` messages. */
    readonly localFonts?: boolean;
}
/** Settings that can change after `init`. Tracks pick them up and the frame draws again. */
export interface WorkerSettingsUpdate {
    readonly renderer?: WorkerRendererSettings;
    readonly fonts?: {
        readonly defaultFamily?: string | null;
        readonly fallbackFamilies?: readonly (string | FallbackEntry)[];
        readonly catalogUrl?: string;
        readonly lazyFonts?: Readonly<Record<string, string>>;
    };
    /** null turns the conversion off. */
    readonly colorMatrix?: ColorSpace | null;
    /** Report which events entered and left the screen with each frame. */
    readonly cues?: boolean;
}
/** An ASS event, as `cueenter` and `cueexit` report it. */
export interface CueData {
    /** Index in the track, in file order. */
    readonly index: number;
    readonly startMs: number;
    readonly endMs: number;
    readonly layer: number;
    /** The Text field as written, with its override tags. */
    readonly text: string;
}
export type ToWorker = {
    readonly type: 'init';
    readonly version: number;
    readonly canvas: OffscreenCanvas;
    readonly init: WorkerInit;
    /**
     * A second canvas, shown while the WebGPU device starts: WebGL2 draws on it until then. The
     * worker is ready without the device, and reports it with `backend`.
     */
    readonly bootstrapCanvas?: OffscreenCanvas;
    /** Font files to load while the device is made. */
    readonly fonts?: readonly WorkerFontInput[];
    /** Font workers unpack the packed files of `fonts` and answer here. */
    readonly fontLanes?: readonly FontLane[];
}
/** The page shows the canvas that `backend` named. */
 | {
    readonly type: 'canvas-shown';
}
/** The answer to `font-worker-request`, without `port` when the page makes no more. */
 | {
    readonly type: 'font-port';
    readonly port?: MessagePort;
}
/** The page saw the font worker fail, which this end of its port cannot see. */
 | {
    readonly type: 'font-worker-failed';
} | {
    readonly type: 'load';
    readonly ref: number;
    readonly id: number;
    readonly data: string | Uint8Array;
    readonly language?: string;
    readonly storageWidth?: number;
    readonly storageHeight?: number;
}
/** Frees a loaded track that is not shown. */
 | {
    readonly type: 'unload';
    readonly id: number;
}
/** Swaps to a loaded track once its fonts and first frame at `timeMs` are ready. null shows nothing. */
 | {
    readonly type: 'select';
    readonly ref: number;
    readonly id: number | null;
    readonly timeMs: number;
}
/** `nextMs` is the time the next frame is expected at, for drawing it ahead. */
 | {
    readonly type: 'frame';
    readonly seq: number;
    readonly timeMs: number;
    readonly nextMs?: number;
} | {
    readonly type: 'resize';
    readonly width: number;
    readonly height: number;
}
/** The video size became known or changed, after tracks were loaded. */
 | {
    readonly type: 'storage';
    readonly width: number;
    readonly height: number;
} | {
    readonly type: 'fonts';
    readonly ref: number;
    readonly fonts: readonly WorkerFontInput[];
}
/**
 * Registers the shaper that the module at the absolute URL `module` exports as
 * `createHarfBuzzShaper(options)`, or removes it with null. A bare specifier is rejected with
 * `invalid-argument`: workers have no import maps, so the main thread resolves it first. The
 * `wasm` option may be an absolute URL or a compiled module.
 */
 | {
    readonly type: 'shaper';
    readonly ref: number;
    readonly module: string | null;
    readonly options?: object;
} | {
    readonly type: 'settings';
    readonly ref: number;
    readonly update: WorkerSettingsUpdate;
}
/** The answer to a `call` from the worker. */
 | {
    readonly type: 'reply';
    readonly ref: number;
    readonly value?: unknown;
    readonly error?: WorkerErrorData;
} | {
    readonly type: 'destroy';
}
/** The answer to `raster-request`: a port per raster worker, or none when it could not make them. */
 | {
    readonly type: 'raster-ports';
    readonly ports: readonly MessagePort[];
}
/** The page saw the raster worker behind `ports[index]` fail. */
 | {
    readonly type: 'raster-failed';
    readonly index: number;
};
/** A report from the worker, as plain data. */
export interface WorkerErrorData {
    readonly code: string;
    readonly message: string;
    readonly details?: Readonly<Record<string, unknown>>;
}
export interface FrameDone {
    readonly type: 'frame';
    readonly seq: number;
    readonly timeMs: number;
    /** False when the canvas already showed this frame, so nothing was drawn. */
    readonly changed: boolean;
    /** True when the frame was not drawn because the GPU was still busy with the last one. */
    readonly busy?: true;
    readonly renderMs: number;
    /** Time of the sink call that drew the frame, 0 when nothing was drawn. */
    readonly presentMs: number;
    readonly activeEvents: number;
    readonly replayedEvents: number;
    /** Cache lookups of the frame, outlines, bitmaps and composites together. */
    readonly cacheHits: number;
    readonly cacheMisses: number;
    /** Jobs the raster workers have finished since this worker started. */
    readonly rasterJobs: number;
    /** Events that entered and left since the last frame. Only sent while `cues` is on. */
    readonly cues?: {
        readonly entered: readonly CueData[];
        readonly exited: readonly CueData[];
    };
    /** @internal See `WorkerInit.helperDebug`. */
    readonly helperCounts?: HelperCounts;
}
export type FromWorker = 
/** The raster pool starts and wants `count` raster workers from the page (`rasterFromPage`). */
{
    readonly type: 'raster-request';
    readonly count: number;
}
/** The raster pool stopped: end the raster workers the page made so far. */
 | {
    readonly type: 'raster-stop';
}
/** The worker started. `skipped` says why each better tier was not used. */
 | {
    readonly type: 'ready';
    readonly version: number;
    /** Missing when the device still starts, see `backend`. */
    readonly backend?: BackendType;
    readonly skipped: readonly string[];
}
/** The tier of a worker with a bootstrap canvas, and which canvas it draws on. */
 | {
    readonly type: 'backend';
    readonly backend: BackendType;
    readonly skipped: readonly string[];
    readonly canvas: 'main' | 'bootstrap';
}
/** A packed font waits for a font worker. Answered with `font-port`. */
 | {
    readonly type: 'font-worker-request';
}
/** The kernels of one worker finished loading. Not sent without `WorkerInit.kernels`. */
 | {
    readonly type: 'kernels';
    readonly report: KernelReport;
}
/**
 * The tier lost its context and could not start again, or with `permanent` it cannot work here.
 * The page starts a worker on the next tier, and reports an error for a named tier that is gone.
 * `backend` is the tier that was lost, which the page may not know yet while WebGPU starts.
 */
 | {
    readonly type: 'backend-lost';
    readonly reason: string;
    readonly backend: BackendType;
    readonly permanent?: boolean;
}
/** The worker released its device after `destroy` and closes itself. */
 | {
    readonly type: 'destroyed';
} | {
    readonly type: 'loaded';
    readonly ref: number;
    readonly events: number;
} | {
    readonly type: 'selected';
    readonly ref: number;
}
/** A `fonts`, `shaper` or `settings` request is finished. */
 | {
    readonly type: 'done';
    readonly ref: number;
} | FrameDone
/** A frame request replaced by a newer one before it started. */
 | {
    readonly type: 'dropped';
    readonly seq: number;
}
/** The worker needs something only the page can do. Answer with a `reply` of the same `ref`. */
 | {
    readonly type: 'call';
    readonly ref: number;
    readonly method: 'queryLocalFonts' | 'localFontBlob';
    readonly arg?: string;
}
/** A font, parse or shaping report. `event` has the shape of an `AkemiSubEvent`. */
 | {
    readonly type: 'event';
    readonly event: Readonly<Record<string, unknown>>;
}
/** Fails the request with this `ref`. Has none for a failed frame or a worker that did not start. */
 | {
    readonly type: 'error';
    readonly ref?: number;
    readonly error: WorkerErrorData;
};
