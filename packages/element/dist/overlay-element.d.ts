import { type CaptionUserStyle, type EngineBackend, type EngineFontSource, type EngineNativeFallbackOptions, SubtitleEngine, type TrackType } from '@akemisub/core';
import { type OverlayEngineOptions } from './element-config.js';
declare const Base: typeof HTMLElement;
export declare class AkemiSubOverlay extends Base {
    static readonly observedAttributes: readonly string[];
    private readonly layers;
    private values;
    private readonly changed;
    private scheduled;
    private queue;
    private stopping;
    private engine;
    private engineVideo;
    private loaded;
    private explicitVideo;
    private subscriptions;
    private readonly watchers;
    private readonly watching;
    private sizeObserver;
    private domObserver;
    private readonly onWindowResize;
    constructor();
    /** Id of the video to cover. Without it, the first video inside the element is used. */
    get for(): string | null;
    set for(id: string | null);
    /** URL of the subtitle track. */
    get src(): string | undefined;
    set src(value: string | undefined);
    /** A live `TextTrack` from a player (hls.js, dash.js, native HLS). It wins over `src`. Property only. */
    get track(): TextTrack | undefined;
    set track(value: TextTrack | undefined);
    get type(): TrackType | undefined;
    set type(value: TrackType | undefined);
    get language(): string | undefined;
    set language(value: string | undefined);
    get backend(): EngineBackend | undefined;
    set backend(value: EngineBackend | undefined);
    get workerUrl(): string | URL | undefined;
    set workerUrl(value: string | URL | undefined);
    get timeOffset(): number | undefined;
    set timeOffset(value: number | undefined);
    get fontScale(): number | undefined;
    set fontScale(value: number | undefined);
    get defaultFamily(): string | null | undefined;
    set defaultFamily(value: string | null | undefined);
    /** Font files: URLs, or `{ name, data }` with bytes. Property only for bytes. */
    get fonts(): readonly EngineFontSource[] | undefined;
    set fonts(value: readonly EngineFontSource[] | undefined);
    get lazyFonts(): Readonly<Record<string, string | URL>> | undefined;
    set lazyFonts(value: Readonly<Record<string, string | URL>> | undefined);
    get catalog(): string | URL | undefined;
    set catalog(value: string | URL | undefined);
    get localFonts(): boolean | undefined;
    set localFonts(value: boolean | undefined);
    get nativeFallback(): boolean | EngineNativeFallbackOptions | undefined;
    set nativeFallback(value: boolean | EngineNativeFallbackOptions | undefined);
    get maxRenderHeight(): number | undefined;
    set maxRenderHeight(value: number | undefined);
    get targetFps(): number | undefined;
    set targetFps(value: number | undefined);
    get rasterWorkers(): 'auto' | number | undefined;
    set rasterWorkers(value: 'auto' | number | undefined);
    get userStyle(): CaptionUserStyle | undefined;
    set userStyle(value: CaptionUserStyle | undefined);
    /** Show subtitles in the black bars around the picture. Default false. */
    get useBlackBars(): boolean | undefined;
    set useBlackBars(value: boolean | undefined);
    /** CSS pixels kept free at the bottom of the picture for a control bar. Default 0. */
    get bottomInset(): number | undefined;
    set bottomInset(value: number | undefined);
    /** Every other engine option, such as `margins`, `cacheLimits` or `wasmKernels`. Property only. */
    get options(): OverlayEngineOptions | undefined;
    set options(value: OverlayEngineOptions | undefined);
    /** The engine while it runs, for calls the element has no property for. */
    get subtitleEngine(): SubtitleEngine | null;
    /**
     * Resolves once the engine that this element stopped last has ended its worker, and right away
     * when there is none. Wait for it after removing the element and before removing a player whose
     * stream is still attached.
     */
    get stopped(): Promise<void>;
    /** The video the element covers, or null. */
    get video(): HTMLVideoElement | null;
    /**
     * Covers this video, which `for` cannot name when it sits inside the shadow root of a player.
     * Like `for`, the element is placed over the video. null goes back to `for` or the child video.
     */
    set video(value: HTMLVideoElement | null);
    /** Measures the video again. Call it when the video moved without changing size. */
    refresh(): void;
    attributeChangedCallback(name: string, _before: string | null, after: string | null): void;
    connectedCallback(): void;
    disconnectedCallback(): void;
    addEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions): void;
    private put;
    private schedule;
    private run;
    private needsNewEngine;
    private start;
    private loadTrack;
    private teardown;
    private get covers();
    private findVideo;
    private watchDom;
    private watchWindow;
    private place;
    private subscribe;
    private dispatch;
    private watchEventName;
    private watchEvent;
    private report;
}
export {};
