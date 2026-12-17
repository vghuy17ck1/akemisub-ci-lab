import type { ColorSpace } from '../render/color-matrix.js';
import { type FrameListener } from './frame-driver.js';
import { type Presentation } from './presentation.js';
import { type HostColor, type VideoColors } from './video-color.js';
import { type VideoRect } from './video-rect.js';
export interface VideoHostOptions {
    readonly video: HTMLVideoElement;
    /** The element the picture is positioned in. Default: the parent of the video. */
    readonly container?: HTMLElement;
    /** Tallest canvas in device pixels. Default 2160. */
    readonly maxRenderHeight?: number;
    /** Most frames per second reported to `onFrame` while playing. Default: every presented frame. */
    readonly targetFps?: number;
}
/** What the host knows. The object is reused: read it, do not keep a copy of its numbers. */
export interface VideoHostState {
    /** The displayed picture in CSS px, from the top left of the container's padding box. */
    readonly rect: VideoRect;
    /** The canvas size that covers `rect`, in device pixels. */
    readonly width: number;
    readonly height: number;
    /** The padding box of the container in CSS px, for subtitles that use the black bars. */
    readonly box: VideoRect;
    /** The canvas size that covers `box`, in device pixels. */
    readonly boxWidth: number;
    readonly boxHeight: number;
    readonly devicePixelRatio: number;
    /** The size of the video in pixels, 0 until it is known. */
    readonly storageWidth: number;
    readonly storageHeight: number;
    readonly presentation: Presentation;
    /** False where the page elements are not on screen (a native player), so native cues must show. */
    readonly overlayVisible: boolean;
    /** What the browser decoded: matrix, primaries, transfer and range, null where unknown. */
    readonly color: HostColor;
    /** The conversion target for script colors, null for unknown or RGB video. */
    readonly colorMatrix: ColorSpace | null;
    /**
     * Language of the showing text track, else of the page `lang`: the primary subtag and the full
     * tag (zh-Hant picks other Han forms than zh-Hans). For SRT and WebVTT captions; the ASS renderer
     * does not use it, since an explicit language turns off the script header and detection.
     */
    readonly language: string | undefined;
    readonly languageTag: string | undefined;
}
export interface VideoHostEventMap {
    /** The rectangle or the canvas size changed. */
    rect: VideoHostState;
    /** The size of the video changed. */
    storage: VideoHostState;
    presentation: VideoHostState;
    color: VideoHostState;
    language: VideoHostState;
    /** A subtitle or caption track was added or removed, or changed its mode. */
    tracks: VideoHostState;
}
/** The members of a WebCodecs `VideoFrame` that `presentVideoFrame` reads. */
export interface PresentedFrame {
    /** In microseconds. */
    readonly timestamp: number;
    readonly displayWidth: number;
    readonly displayHeight: number;
    readonly colorSpace?: VideoColors;
}
export declare class VideoHost {
    readonly video: HTMLVideoElement;
    readonly container: HTMLElement;
    readonly state: VideoHostState;
    private readonly mutable;
    private readonly maxRenderHeight;
    private readonly emitter;
    private readonly driver;
    private readonly size;
    private readonly before;
    private readonly boxBefore;
    private readonly boxSize;
    private readonly dpr;
    private readonly observer;
    private readonly onSizeEvent;
    private readonly cueHider;
    private readonly flags;
    private readonly presentationWatcher;
    private readonly onPresentation;
    private readonly onColorEvent;
    private readonly onColorRetry;
    private colorTries;
    private colorRetry;
    private readonly onTracksEvent;
    private destroyed;
    private constructor();
    /** Throws `invalid-argument` for a bad option. Needs a browser. */
    static create(options: VideoHostOptions): VideoHost;
    on<K extends keyof VideoHostEventMap>(type: K, listener: (event: VideoHostEventMap[K]) => void): () => void;
    /**
     * Calls `listener` with the media time in ms for each presented frame, and with the exact time
     * after a pause, a seek, a rate change or a new source. The clock starts with the first
     * listener. Returns a function that removes it.
     */
    onFrame(listener: FrameListener): () => void;
    /** Reports the current time to the frame listeners now. */
    requestFrame(): void;
    /** The subtitle and caption tracks of the video, as the player has them now. */
    textTracks(): TextTrack[];
    /**
     * Hides the browser's own cue rendering while the overlay is visible, and shows it where the
     * overlay is not (native fullscreen, PiP, AirPlay). Returns a function that gives the request
     * back. Used by `NativeCueSource`.
     */
    holdNativeCues(): () => void;
    /** Measures again. Emits `rect` or `storage` when something changed. */
    refresh(): void;
    /**
     * Tells the host about a frame a WebCodecs player is about to draw: reports its time to the
     * frame listeners, and takes the video size and the colors from it. The frame is not closed or
     * kept, that stays the job of the caller.
     */
    presentVideoFrame(frame: PresentedFrame): void;
    /** Stops watching and drops the listeners. */
    destroy(): void;
    private readPresentation;
    private cancelColorRetry;
    private readColor;
    private setColors;
    private readLanguage;
}
