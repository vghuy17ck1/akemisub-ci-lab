import { type Face } from '@akemisub/text';
import type { AssStyleRecord, AssTrack } from '../ass/model.js';
import { type SlotEvents } from '../ass/slot-track.js';
import { type StyleOverride, type StyleOverrideFlags, type UserStyle } from '../ass/tags/style-override.js';
import type { ParseWarningEvent } from '../errors/events.js';
import { type FontDesc, type FontSet, type FontSets } from '../fonts/font-set.js';
import { FontUseIndex } from '../fonts/index.js';
import type { BlurKernel, DrawingKernel, FillKernel, MaskKernel, StrokeKernel } from '../kernels/kernel-types.js';
import { BufferPool } from '../raster/buffer-pool.js';
import { type CacheLimits } from '../raster/cache-limits.js';
import { GlyphRasterContext } from '../raster/combine.js';
import type { MaskRegion } from '../raster/mask-region.js';
import { type RasterPool } from '../raster/pool-jobs.js';
import { ShaperRouter } from '../shaping/index.js';
import { DrawnEvent, type EventSource } from './drawn-event.js';
import { FramePlan } from './frame-plan.js';
import { type RendererFeature, type RendererFeatures, type RendererMargins } from './renderer-settings.js';
import { type CpuRendererStats } from './renderer-stats.js';
export interface CpuRendererOptions {
    readonly fonts: FontSets;
    readonly script: string | Uint8Array;
    readonly width: number;
    readonly height: number;
    /** Video size for ScaledBorderAndShadow and LayoutRes aspect handling. Defaults to the frame. */
    readonly storageWidth?: number;
    readonly storageHeight?: number;
    /** 4 for 16 px tiles (libass default), 5 for 32 px tiles. */
    readonly tileOrder?: 4 | 5;
    /** Glyph pixels a frame needs before the pool makes its masks. Tests use 0. */
    readonly poolMinArea?: number;
    /** Outline points a frame needs before the pool makes its masks, with kernels. Tests use 0. */
    readonly poolMinJobPoints?: number;
    /** Outline points a mask needs to go to the pool as its outline. Tests use 0. */
    readonly outlineJobMinPoints?: number;
    /** Pending glyph pixels that send a chunk of jobs during layout. Tests use 1. */
    readonly poolChunkArea?: number;
    /** WebAssembly kernels for scan conversion. Same output as the TypeScript ones. */
    readonly fillKernel?: FillKernel | null;
    /** WebAssembly Gaussian blur, from the kernels of this worker. */
    readonly blurKernel?: BlurKernel | null;
    /** WebAssembly mask add and shift, from the kernels of this worker. */
    readonly maskKernel?: MaskKernel | null;
    /** WebAssembly drawing parser, from the kernels of this worker. */
    readonly drawingKernel?: DrawingKernel | null;
    /** WebAssembly outline stroker, from the kernels of this worker. */
    readonly strokeKernel?: StrokeKernel | null;
    /** @internal Looks up the masks of a whole frame first and makes them afterwards. Same output. */
    readonly deferRaster?: boolean;
    /** @internal Fills a recycled mask buffer with a byte before it is used, to find code that reads old bytes. Tests only. */
    readonly poisonRecycled?: boolean;
    /**
     * @internal For a helper, which draws some of the events: the tag program starts small, and the
     * buffer pool is smaller and without slabs.
     */
    readonly lean?: boolean;
    /** @internal Set false to give every cache miss its own new buffer, for comparing. */
    readonly recycleBuffers?: boolean;
    /** Kernel memory that mask buffers are cut from, so the kernels can use them in place. */
    readonly maskRegion?: MaskRegion | null;
    /** @internal The device filters the masks (see `FILTER_GPU`): plans carry unfiltered masks with owners. */
    readonly gpuFilters?: boolean;
    /** @internal Builds the images of a frame after the masks of all its events, as `deferRaster` does, but with masks made on the spot. Same output. */
    readonly twoStage?: boolean;
    /** @internal Makes pending masks in other threads. Implies `deferRaster`. */
    readonly rasterPool?: RasterPool;
    /** Advanced: cache sizes. See `CacheLimits`. */
    readonly cacheLimits?: CacheLimits;
    /** ass_set_font_scale: scales all text. 1 keeps the sizes of the script. */
    readonly fontScale?: number;
    /** ass_set_margins: pixels of the frame kept free of subtitles, in libass order of use. */
    readonly margins?: RendererMargins;
    /** ass_set_use_margins: lets events that are not positioned use the margin area. */
    readonly useMargins?: boolean;
    /** ass_set_line_position: moves events that are not positioned, in percent of the frame height. */
    readonly linePosition?: number;
    /** Frame pixels that bottom aligned events which are not positioned keep free. Not in libass. */
    readonly bottomInset?: number;
    /** ass_set_pixel_aspect. With a storage size it only scales x positions. Give `storageWidth: 0` to set the layout size too. */
    readonly pixelAspect?: number;
    /** ass_set_selective_style_override and ass_set_selective_style_override_enabled. */
    readonly styleOverride?: StyleOverride;
    /** ass_track_set_feature. */
    readonly features?: RendererFeatures;
    /**
     * Language of the text, like 'ja', 'zh' or 'ko', for picking among CJK fallback faces. Wins over
     * the script's `Language:` header and over detection from the text.
     */
    readonly language?: string | undefined;
    /** @internal A track that is used as it is, instead of parsing `script`. */
    readonly track?: AssTrack;
    /** Called for each problem the parser found and worked around. */
    readonly onWarning?: (warning: ParseWarningEvent) => void;
    /** Picks the shaper per script. Share one between renderers to register a shaper once. */
    readonly shapers?: ShaperRouter;
}
/** Thrown by `renderNow` when the masks of the frame are made by a pool: `render` waits for them. */
export declare class RasterPendingError extends Error {
    constructor();
}
/** The settings that shape the images of a renderer, for another one to draw the same. */
export interface RendererConfig {
    readonly width: number;
    readonly height: number;
    readonly storageWidth: number | undefined;
    readonly storageHeight: number | undefined;
    readonly fontScale: number;
    readonly margins: RendererMargins;
    readonly useMargins: boolean;
    readonly linePosition: number;
    readonly bottomInset: number;
    readonly pixelAspect: number;
    readonly userStyle: AssStyleRecord;
    readonly overrideBits: number;
    readonly language: string | undefined;
    readonly bidiBrackets: boolean;
    readonly wholeTextLayout: boolean;
    readonly cacheLimits: CacheLimits;
}
/** Keeps the layout context and caches across frames, like a libass renderer. */
export declare class CpuRenderer {
    private static readonly STEP_MS;
    private static readonly MAX_STEP_MS;
    private static readonly PREPARE_FILL;
    readonly track: AssTrack;
    raster: GlyphRasterContext;
    /** The frame plan of the last `render` call. */
    readonly images: FramePlan;
    /** @internal Events that other renderers drew for the next frame. */
    eventSource: EventSource | null;
    /** @internal Set while the pool's workers are busy: masks are then made here. */
    poolPaused: boolean;
    private sharing;
    private fusedFrame;
    private builtOwn;
    private finishedAt;
    private readonly eventImages;
    private readonly drawnEvents;
    private eventsDrawn;
    /** @internal Counts up when `config()` changes. */
    configVersion: number;
    /** @internal Counts up when the font sets are dropped. */
    fontEpoch: number;
    private resolved;
    private resolveArena;
    private prepareRuns;
    private readonly preparePlacement;
    private readonly ctx;
    private readonly scale;
    private readonly arena;
    private readonly active;
    private readonly lastActive;
    private lastCount;
    private planKept;
    private readonly planTimes;
    private readonly builder;
    private readonly reuse;
    private readonly moves;
    private readonly collisions;
    private readonly scratch;
    private slots;
    private readonly slotOfEvent;
    private readonly ownEvents;
    private readonly sharedRuns;
    private readonly sharedInput;
    private readonly tileOrder;
    private readonly poolMinArea;
    private readonly poolMinJobPoints;
    private readonly outlineJobMinPoints;
    private readonly poolChunkArea;
    private readonly fillKernel;
    private readonly blurKernel;
    private readonly maskKernel;
    private deferRaster;
    private fused;
    private readonly wantDefer;
    private readonly twoStageOnly;
    private buffers;
    private readonly lean;
    private readonly poisonRecycled;
    private readonly recycleBuffers;
    private lease;
    private gpuFilters;
    private pool;
    private limits;
    private fontScale;
    private margins;
    private useMargins;
    private linePosition;
    private bottomInset;
    private pixelAspect;
    private language;
    private userStyle;
    private overrideBits;
    private readonly counters;
    private readonly clock;
    private stagedValid;
    private stagedTimeMs;
    private stagedCount;
    private stagedSlots;
    private stagedReplayed;
    private readonly flightFrames;
    private readonly flightJobs;
    private readonly flightRuns;
    private sentEntries;
    private scannedEntries;
    private waitingPixels;
    private lastMissArea;
    private lastMissPoints;
    private sentPixels;
    private readonly seen;
    private readonly getString;
    private width;
    private height;
    private storageWidth;
    private storageHeight;
    constructor(options: CpuRendererOptions);
    /** Counters of the last frame and of all frames, and the fill of the caches. */
    get stats(): Readonly<CpuRendererStats>;
    /** ass_set_font_scale. Cached masks are dropped. */
    setFontScale(fontScale: number): void;
    /** ass_set_margins, with its argument order. Cached masks are dropped. */
    setMargins(top: number, bottom: number, left: number, right: number): void;
    /** ass_set_use_margins. */
    setUseMargins(useMargins: boolean): void;
    /** ass_set_line_position. Cached masks are dropped. */
    setLinePosition(linePosition: number): void;
    /** Moves bottom aligned events that are not positioned up. Cached masks stay. */
    setBottomInset(pixels: number): void;
    /** ass_set_pixel_aspect. Cached masks are dropped. */
    setPixelAspect(pixelAspect: number): void;
    /** ass_set_selective_style_override and ass_set_selective_style_override_enabled. */
    setStyleOverride(style: UserStyle, apply: StyleOverrideFlags): void;
    /** The language for CJK fallback, or undefined to use the header and the text. Drops cached fonts. */
    setLanguage(language: string | undefined): void;
    /** ass_track_set_feature. */
    setFeature(feature: RendererFeature, enable: boolean): void;
    /** Like ass_set_cache_limits. Takes effect when the caches are next cut. */
    setCacheLimits(glyphMax: number, bitmapMaxMegabytes: number): void;
    /** @internal The face a font description selects when it is loaded. */
    loadedFace(desc: FontDesc): Face | undefined;
    /** @internal With `parties` above 1, the caches are sized for one of that many renderers. */
    config(parties?: number): RendererConfig;
    /** @internal Takes the settings of another renderer. Caches are dropped. */
    applyConfig(c: RendererConfig): void;
    /** Changes the frame size, like ass_set_frame_size. Cached masks are dropped. */
    resize(width: number, height: number): void;
    /** Changes the video size that ScaledBorderAndShadow and LayoutRes use. Cached masks are dropped. */
    setStorageSize(width: number, height: number): void;
    /**
     * Switches between CPU filtered masks and masks the device filters. The caches and kept events
     * are dropped, so a frame never mixes the two.
     */
    setGpuFilters(on: boolean): void;
    /** Call after fonts were added to or removed from the FontManager. Cached faces and masks are dropped. */
    fontsChanged(): void;
    private clearFonts;
    /** @internal The fallback language id of an event. */
    languageOf(ev: number): number;
    /**
     * @internal For a `slotTrack`: puts `added` into their slots, after emptying every slot when
     * `reset`. `languages` holds the language of each slot in `slots`.
     */
    loadSlots(slots: Int32Array, languages: Uint8Array, added: SlotEvents, reset: boolean): void;
    /** @internal Empties every slot of a `slotTrack`, and what was learned from their events. */
    dropSlots(): void;
    /** @internal Reads the tags of the events just put in `slots[0, count)`. */
    readSlots(slots: Int32Array, count: number): void;
    /** @internal The fallback language of each of the events in `slots`. */
    setLanguages(slots: Int32Array, languages: Uint8Array): void;
    /** @internal The font sets used since they were last dropped. */
    get usedFontSets(): readonly FontSet[];
    /**
     * @internal The events `render(timeMs)` has to draw, written to `out`, after their font lookups
     * unless `resolve` is false. Other renderers may draw them: see `eventSource`.
     */
    eventsToDraw(timeMs: number, out: Int32Array, resolve?: boolean): number;
    /** @frameLoop */
    private resolveFonts;
    /**
     * @internal Lays out event `ev` at `timeMs` and makes its masks, between frames, so the frame that
     * first shows it finds them in the caches. Leaves the frame state as it was. False when the
     * caches are too full to take more.
     * @frameLoop
     */
    prepareEvent(ev: number, timeMs: number): boolean;
    /** Renders one frame. Shapers load on demand, so the call is async. */
    render(timeMs: number): Promise<FramePlan>;
    private static loadMissing;
    /**
     * @internal Like `render`, drawing the events `eventSource` does not claim while the others are
     * made elsewhere. `claimed` is called once this renderer has drawn its own, and resolves when
     * `eventSource` can give the others.
     */
    renderShared(timeMs: number, claimed: () => Promise<void>): Promise<FramePlan>;
    /**
     * @internal Draws events without their frame: no replay, order or collisions. For a renderer
     * with no raster pool. The result holds until the next call.
     */
    renderEvents(timeMs: number, events: ArrayLike<number>, append?: boolean): Promise<readonly DrawnEvent[]>;
    /** @frameLoop */
    private renderEventsNow;
    /**
     * @internal The events drawn by the calls of `renderEvents` since the last `beginEvents` or call
     * without `append`. `append` adds to them, and the images of all hold until the next of those.
     */
    get appendedEvents(): number;
    /** @internal Starts a run of `renderEvents` calls with `append`. @frameLoop */
    beginEvents(): void;
    /** @internal Ends a run of `renderEvents` calls with `append`. @frameLoop */
    endEvents(): void;
    private finishStaged;
    private addEarlierPasses;
    /**
     * Renders one frame without waiting. Throws `ShaperNotLoadedError` when the text needs a shaper
     * that is not loaded yet: load it (see `render`) and call again.
     *
     * @frameLoop
     */
    renderNow(timeMs: number): FramePlan;
    /** @frameLoop */
    private drawClaimed;
    private holdStage;
    /** @frameLoop */
    private stageTwo;
    /** @frameLoop */
    private buildSlot;
    /** @frameLoop */
    private keepRemote;
    /** @frameLoop */
    private sendChunk;
    /** @frameLoop */
    private switchRaster;
    private abandonFlight;
    private makeMasks;
    /** @frameLoop */
    private canKeepPlan;
    /** @frameLoop */
    private findPlanTimes;
    /** Indexes of the events drawn by the last `render` call, in start order. Valid until the next call. */
    activeEvents(): Int32Array;
    /** The font descriptions the script uses and when, found per time range, for `FontManager.prefetch`. */
    fontUses(): FontUseIndex;
    /** @frameLoop */
    private endFrame;
    /** @frameLoop */
    private markSeen;
    private readonly cpuMasksOf;
    /** @frameLoop */
    private finishFrame;
    /** @frameLoop */
    private shiftImages;
    /** @frameLoop */
    private static sortSlots;
    /** @frameLoop */
    private static after;
    /** @frameLoop */
    private slot;
    /** @internal Lets go of the images kept for events that look the same, and their masks. */
    forgetKeptImages(): void;
    /** @internal The mask buffers kept for reuse. Tests only. */
    get bufferPool(): BufferPool;
    /** Gives the mask region back, for a renderer that is dropped. It cannot render afterwards. */
    dispose(): void;
    private resetRaster;
    private applyOptions;
    private applyStyleOverride;
    /** Like ass_reconfigure: new scale, empty caches and fresh collision state. */
    private reconfigure;
    /** Forgets kept events and collision state, for a setting that changes the layout. */
    private invalidateLayout;
    private applyCacheLimits;
    private updateScale;
}
