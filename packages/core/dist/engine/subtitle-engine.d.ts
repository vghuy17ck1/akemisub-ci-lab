import type { EngineEventMap, EngineEventType, EngineStats } from './engine-events.js';
import { type EngineOptions, type EngineSettings, type FontSources } from './engine-options.js';
import { type TrackType } from './track-type.js';
/** A track the engine has loaded. Pass it to `select`. */
export interface SubtitleTrack {
    readonly id: number;
    readonly type: TrackType;
    /** Number of events (dialogue lines), or of cues for SRT and WebVTT. */
    readonly events: number;
    readonly language: string | undefined;
}
/** Where a track comes from: exactly one of `url`, `text` or `data`. */
export interface TrackSource {
    readonly url?: string | URL;
    readonly text?: string;
    readonly data?: ArrayBuffer | Uint8Array;
    /**
     * A live `TextTrack` whose cues come and go while it plays (hls.js, dash.js, native HLS). Cues
     * added, removed or changed later show up. The mode of the track is not changed, but the cues
     * are only readable while the player has it `showing` or `hidden`. While the track is selected,
     * the browser's own drawing of its cues is hidden. Give this or one of the others.
     */
    readonly track?: TextTrack;
    /** Skips detection by option, extension and content. */
    readonly type?: TrackType;
    /** Language of the track for CJK fallback, like 'ja'. Wins over the script header and the text. */
    readonly lang?: string;
    /** Fetch options for `url`. */
    readonly credentials?: RequestCredentials;
    readonly headers?: HeadersInit;
    readonly signal?: AbortSignal;
}
/** The shaper module the worker loads. Resolved against the page, since workers have no import maps. */
export interface ShaperSource {
    /** URL of a module that exports `createHarfBuzzShaper`, like `@akemisub/shaper-harfbuzz`. */
    readonly module: string | URL;
    /** The WASM file as a URL, or a compiled module. */
    readonly wasm?: string | URL | object;
}
export declare class SubtitleEngine {
    private readonly options;
    private readonly emitter;
    private settings;
    private client;
    private canvas;
    private bootstrapCanvas;
    private readonly host;
    private readonly ownsHost;
    private readonly hostListeners;
    private width;
    private height;
    private readonly tracks;
    private selectedId;
    private workerSelected;
    private captionRenderer;
    private liveWatcher;
    private showNative;
    private fallback;
    private fallbackToken;
    private stopping;
    private fallbackTrack;
    private sentBars;
    private sentInset;
    private nextTrack;
    private lastMediaMs;
    private lastNextMs;
    private fontFiles;
    private lazyFonts;
    private catalogUrl;
    private shaper;
    private backend;
    private wantsCues;
    private statsTimer;
    private recovering;
    private crashTimes;
    private destroyed;
    private failed;
    private requested;
    private drawn;
    private unchanged;
    private dropped;
    private gpuBusy;
    private retrying;
    private retrySeq;
    private retryTimer;
    private droppedUnreported;
    private lastDropReport;
    private lastRenderMs;
    private renderMsSum;
    /** @internal The last counts of the event helpers, for a measuring page. */
    helperCounts: unknown;
    private presentMsSum;
    private renderCount;
    private maxRenderMs;
    private activeEvents;
    private replayedEvents;
    private cacheHits;
    private cacheMisses;
    private rasterJobs;
    private workerRasterJobs;
    private restarts;
    private readonly kernelReports;
    private readonly lostBackends;
    private slow;
    private fastRun;
    private constructor();
    /**
     * Starts the worker and the canvas. Rejects with `not-supported` when the browser cannot give a
     * canvas to a worker, and with `invalid-argument` for a bad option.
     */
    static create(options: EngineOptions): Promise<SubtitleEngine>;
    /** The loaded track that is shown, or null. */
    get selected(): SubtitleTrack | null;
    on<K extends EngineEventType>(type: K, listener: (event: EngineEventMap[K]) => void): () => void;
    off<K extends EngineEventType>(type: K, listener: (event: EngineEventMap[K]) => void): void;
    /**
     * Loads a track into the worker without showing it. Rejects with `unknown-track-type`,
     * `track-load-failed`, `too-large` or `ass-invalid-script`. SRT and WebVTT are parsed here and
     * shown by the caption renderer when selected; parse problems come as `error` events.
     */
    load(source: TrackSource): Promise<SubtitleTrack>;
    private loadLive;
    /** Shows a loaded track, or nothing for null. The old frame stays until the new one is ready. */
    select(track: SubtitleTrack | null): Promise<void>;
    private watchLive;
    private stopLive;
    /** Frees a loaded track. A shown track is deselected first. */
    unload(track: SubtitleTrack): Promise<void>;
    /** Adds fonts, lazy fonts or a catalog. Fonts add to those already there. */
    setFonts(sources: FontSources): Promise<void>;
    /** Changes settings. Bad values throw `invalid-argument` and change nothing. */
    setOptions(update: EngineSettings): Promise<void>;
    /** Sets the look of SRT and WebVTT captions, replacing the earlier look. ASS ignores it. */
    setUserStyle(style: EngineSettings['userStyle']): void;
    /**
     * Registers an extra shaper for scripts the built-in one is not verified for, or removes it with
     * null. The worker imports the module, so pass a URL, not a package name.
     */
    setShaper(shaper: ShaperSource | null): Promise<void>;
    /**
     * Gives the native fallback another track of the player to write cues to, or null for a track
     * of its own. For players that list one placeholder track per subtitle track, so the cues go to
     * the placeholder that is selected. Does nothing when the fallback is off.
     */
    setNativeFallbackTrack(track: TextTrack | null): void;
    /** Counters since the engine started. */
    stats(): EngineStats;
    /** Draws the frame for the current video time again. */
    refresh(): void;
    /**
     * Stops the worker, removes the canvas and frees everything. Safe to call twice. The promise
     * resolves when the worker released its device, or after 500 ms. The worker itself ends later:
     * 1 s after a video of an engine has new data, else after 30 s.
     */
    destroy(): Promise<void>;
    private startFallback;
    private selectFallback;
    private convertForFallback;
    private emitFallback;
    private parseCaptions;
    private showCaptions;
    private startClient;
    private fontWorkerOption;
    private rasterInit;
    private workerInit;
    private storageSize;
    private measure;
    private takeFrameSize;
    private layoutMargins;
    private placeCanvas;
    private addCanvas;
    private wantsBootstrap;
    private showCanvas;
    private dropBootstrap;
    private removeCanvases;
    private resized;
    private barsChanged;
    private insetFrame;
    private sendInset;
    private sendBars;
    private withHostDefaults;
    private hostColorChanged;
    private storageChanged;
    private selectBackend;
    private backendLost;
    private recover;
    private restart;
    private onTime;
    private frameTime;
    private sendFrame;
    private frameDone;
    private checkSpeed;
    private frameDropped;
    private workerEvent;
    private listeningChanged;
    private answerCall;
    private rememberFonts;
    private fetchTrack;
    private ready;
    private assertAlive;
    private fail;
}
/** Starts an engine. See `SubtitleEngine.create`. */
export declare function createSubtitleEngine(options: EngineOptions): Promise<SubtitleEngine>;
