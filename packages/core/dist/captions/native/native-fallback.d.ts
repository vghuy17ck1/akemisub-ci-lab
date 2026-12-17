import type { VideoHost } from '../../host/video-host.js';
import { type CueWindowOptions } from './cue-window.js';
import type { NativeCue } from './native-cue.js';
export interface NativeFallbackOptions extends CueWindowOptions {
    /** A track the player made. Its mode is left to the player. Default: a track made here. */
    readonly track?: TextTrack;
}
export declare function supportsNativeCues(scope?: object): boolean;
export declare class NativeCueFallback {
    /** Cues the browser refused, in the whole life of this fallback. */
    rejected: number;
    private readonly host;
    private readonly video;
    private provided;
    private readonly windowOptions;
    private readonly onChange;
    private readonly held;
    private readonly regions;
    private readonly stops;
    private cues;
    private window;
    private request;
    private track;
    private language;
    private offset;
    private generation;
    private timer;
    private release;
    private wasActive;
    private destroyed;
    constructor(host: VideoHost, options?: NativeFallbackOptions, onChange?: (active: boolean) => void);
    /** The track the cues go to, or null before the first selection. */
    get nativeTrack(): TextTrack | null;
    /** True while the cues are on the native track in a native presentation. */
    get active(): boolean;
    /** The cues on the track now. */
    get heldCount(): number;
    /** Selects the cues to show natively, replacing the earlier ones. null deselects. */
    setCues(cues: readonly NativeCue[] | null, language?: string): void;
    /**
     * Selects a track whose cues are not made yet. `request` is called once, when a native
     * presentation first needs them, and should answer with `setCues`.
     */
    setCuesOnDemand(request: () => void, language?: string): void;
    /** Moves the cues to another track of the player, or back to a track made here (null). */
    setProvidedTrack(track: TextTrack | null): void;
    /** Moves the cues like the engine's `timeOffset`, in ms. Positive shows them earlier. */
    setTimeOffset(ms: number): void;
    /** Empties an own track and leaves it disabled. The track itself stays on the video. */
    destroy(): void;
    private get native();
    private get selected();
    private get live();
    private isActive;
    private makeTrack;
    private sync;
    private onTime;
    private pump;
    private clearTrack;
    private rewriteCues;
    private toVttCue;
    private regionFor;
}
