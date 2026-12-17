import type { CaptionUserStyle } from '../../engine/engine-options.js';
import type { VideoHost } from '../../host/video-host.js';
import type { ParsedCaptions } from '../parse-stream.js';
import { type TextDirection } from './cue-layout.js';
export interface CaptionRendererOptions {
    /** Shared with the other layers. The renderer leaves it running on destroy. */
    readonly host: VideoHost;
    readonly captions: ParsedCaptions;
    /** Default `ltr`. */
    readonly dir?: TextDirection;
    /** Language tag of the cues. Default: the language of the host, which follows the showing track and the page. */
    readonly language?: string;
    /** The viewer's caption settings. They win over the styles of the cue file. */
    readonly userStyle?: CaptionUserStyle;
    /** Like the engine's `timeOffset`, in ms: positive shows cues earlier. Default 0. */
    readonly timeOffset?: number;
    /** Lay the cues out over the whole container box, not only the picture. Default false. */
    readonly useBlackBars?: boolean;
    /** CSS pixels kept free at the bottom for cues with `line: auto`. Default 0. */
    readonly bottomInset?: number;
}
export interface CaptionRendererStats {
    readonly activeCues: number;
    /** Times the cues were laid out: when the active cues or the size changed. */
    readonly layouts: number;
    /** Frames reported by the host. */
    readonly frames: number;
}
export declare class CaptionRenderer {
    private static readonly MAX_BUILT;
    private static readonly FONT_HEIGHT_SHARE;
    private static readonly REGION_LINE_SHARE;
    private static readonly SCROLL_MS;
    private static invalid;
    /** The element in the page that holds the captions. */
    readonly element: HTMLElement;
    private readonly host;
    private readonly dir;
    private readonly root;
    private readonly probe;
    private readonly styles;
    private readonly stops;
    private captions;
    private index;
    private rank;
    private active;
    private shown;
    private shownCount;
    private records;
    private regions;
    private current;
    private layouts;
    private frames;
    private timeOffset;
    private useBlackBars;
    private bottomInset;
    private destroyed;
    private constructor();
    /** Throws `invalid-argument` for a missing host or captions. Needs a browser. */
    static create(options: CaptionRendererOptions): CaptionRenderer;
    /** Replaces the cues. */
    setCaptions(captions: ParsedCaptions): void;
    /**
     * Sets the viewer's caption settings, replacing the earlier ones. Bad values throw
     * `invalid-argument` and change nothing. They are set as `--akemisub-caption-*` custom
     * properties on `element`.
     */
    setUserStyle(style: CaptionUserStyle): void;
    /** Moves the cues like the engine's `timeOffset`, in ms. Positive shows them earlier. */
    setTimeOffset(ms: number): void;
    /** Moves cues with `line: auto` up by this many CSS pixels. Positioned cues stay. */
    setBottomInset(pixels: number): void;
    /** Lays the cues out over the whole box (true) or the picture (false). */
    setUseBlackBars(on: boolean): void;
    private applyUserStyle;
    private setLanguage;
    stats(): CaptionRendererStats;
    destroy(): void;
    /** @frameLoop */
    private readonly onTime;
    /** @frameLoop */
    private evaluate;
    /** @frameLoop */
    private markTimestamps;
    private resized;
    private area;
    private placeElement;
    private record;
    private trim;
    private showActive;
    private lineHeight;
    private layout;
    private scrollUp;
}
