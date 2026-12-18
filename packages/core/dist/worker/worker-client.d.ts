import { AkemiSubError } from '../errors/akemisub-error.js';
import type { KernelReport } from '../kernels/kernel-types.js';
import type { BackendType } from '../render/frame-payload.js';
import type { FontWorkerHandle } from './font-port.js';
import { type FrameDone, type FromWorker, type ToWorker, type WorkerErrorData, type WorkerFontInput, type WorkerInit, type WorkerSettingsUpdate } from './protocol.js';
import type { RasterWorkerHandle } from './raster-port.js';
/** What the client needs of a Worker, so tests can pass a stand-in. */
export interface WorkerLike {
    postMessage(message: ToWorker, transfer?: Transferable[]): void;
    addEventListener(type: 'message', listener: (event: MessageEvent<FromWorker>) => void): void;
    addEventListener(type: 'error' | 'messageerror', listener: (event: Event) => void): void;
    terminate(): void;
}
export interface WorkerClientOptions {
    readonly init: WorkerInit;
    /** Makes the worker. Default: the module worker beside this file. */
    readonly createWorker?: () => WorkerLike;
    /**
     * Makes one raster worker, when the layout worker asks for them (`init.rasterFromPage`). Default:
     * the module at `init.rasterWorkerUrl`, else the one beside this file. The layout worker gets a
     * port to each, and the client stops them with it.
     */
    readonly createRasterWorker?: () => RasterWorkerHandle;
    /**
     * Makes a worker that unpacks WOFF and WOFF2 files, when one comes up, and up to three for
     * several large files. They are stopped with the client. Without one the worker unpacks them.
     */
    readonly createFontWorker?: () => FontWorkerHandle;
    /** Makes the canvas the worker draws on. It is transferred to the worker. */
    readonly createCanvas: () => OffscreenCanvas;
    /**
     * Makes the canvas WebGL2 draws on while the WebGPU device starts, for `init.backend` `auto` or
     * `webgpu`. `start` then resolves without the device, and `onBackend` reports it.
     */
    readonly createBootstrapCanvas?: () => OffscreenCanvas;
    /**
     * The tier is up. Show the canvas it draws on, `main` or `bootstrap`, and drop the other one.
     * Resolve once it is shown.
     */
    readonly onBackend?: (canvas: 'main' | 'bootstrap') => Promise<void> | void;
    /** Font files the worker loads while it starts. Their bytes are transferred. */
    readonly fonts?: readonly WorkerFontInput[];
    /** A font, parse or shaping report. */
    readonly onEvent?: (event: Readonly<Record<string, unknown>>) => void;
    /** A worker finished loading its WebAssembly kernels. */
    readonly onKernels?: (report: KernelReport) => void;
    /** A frame was drawn, or found to be the same as the one shown. */
    readonly onFrame?: (frame: FrameDone) => void;
    /** A frame request was replaced by a newer one before it started. */
    readonly onDropped?: (seq: number) => void;
    /** Answers what the worker asks of the page (`queryLocalFonts`, `localFontBlob`). */
    readonly onCall?: (method: 'queryLocalFonts' | 'localFontBlob', arg: string | undefined) => Promise<unknown>;
    /** A failure that belongs to no request, such as a failed frame. */
    readonly onError?: (error: AkemiSubError) => void;
    /** The worker died. Make a new client to go on. */
    readonly onCrash?: (error: AkemiSubError) => void;
    /** The worker's tier is lost for good. The canvas cannot take another tier, so start over. */
    readonly onBackendLost?: (reason: string, permanent: boolean, backend: BackendType) => void;
}
export declare function toError(data: WorkerErrorData): AkemiSubError;
export declare class WorkerClient {
    private readonly pending;
    private readonly worker;
    private readonly routed;
    private readonly key;
    private keep;
    private readonly options;
    private nextRef;
    private nextSeq;
    private nextTrack;
    private closed;
    private static readonly destroyTimeoutMs;
    private stopTimer;
    private stopped;
    private markStopped;
    private readonly rasterWorkers;
    private readonly fontWorkers;
    private static readonly maxFontWorkers;
    /** The tier the worker draws with. Undefined while it starts beside a bootstrap canvas. */
    backend: BackendType | undefined;
    /** Why each better tier was not used. */
    skipped: readonly string[];
    private constructor();
    /** Starts the worker and resolves when it is ready. Rejects when it cannot start. */
    static start(options: WorkerClientOptions): Promise<WorkerClient>;
    private startFontWorkers;
    private makeFontWorker;
    private serveRasterRequest;
    private static defaultRasterWorker;
    private stopRasterWorkers;
    /** The font worker module beside this file. */
    static defaultFontWorker(): FontWorkerHandle;
    private static defaultWorker;
    /** Parses a track in the worker. Rejects with `too-large` over a limit. Returns its id. */
    load(data: string | Uint8Array, extra?: {
        language?: string;
        storageWidth?: number;
        storageHeight?: number;
    }): Promise<{
        id: number;
        events: number;
    }>;
    /** Shows a loaded track once its fonts and first frame are ready. The old frame stays until then. */
    select(id: number | null, timeMs: number): Promise<void>;
    unload(id: number): void;
    /** Asks for the frame at `timeMs`. Returns its sequence number. */
    frame(timeMs: number, nextMs?: number): number;
    resize(width: number, height: number): void;
    /** Tells the worker the video size, for tracks loaded before it was known. */
    setStorageSize(width: number, height: number): void;
    /**
     * Adds fonts. Byte buffers are copied, so the caller keeps its own. Pass `owned` when the
     * buffers are copies made for this call: they are then transferred, with no second copy.
     */
    addFonts(fonts: readonly WorkerFontInput[], owned?: boolean): Promise<void>;
    /** See `ToWorker`: `module` exports `createHarfBuzzShaper`. null removes the shaper. */
    setShaper(module: string | null, options?: object | undefined): Promise<void>;
    /** Changes settings. Rejects with `invalid-argument` for a bad value and changes nothing. */
    updateSettings(update: WorkerSettingsUpdate): Promise<void>;
    /**
     * Stops the worker. Open requests reject with `aborted`. The worker releases its device and
     * resets, and is then parked for the next client. Resolves once it is parked: after its 'destroyed'
     * reply, or after 500 ms, when it is parked as not ready. It is terminated when `keep` is false, or
     * when two workers are parked and none is ready.
     */
    destroy(keep?: boolean): Promise<void>;
    private request;
    private send;
    private receive;
    private takeBackend;
    private answer;
    private settle;
    private fail;
    private crash;
    private finishStop;
    private close;
}
