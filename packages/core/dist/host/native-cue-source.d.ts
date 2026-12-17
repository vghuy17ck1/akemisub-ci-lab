import type { VideoHost } from './video-host.js';
export interface NativeCue {
    readonly id: string;
    readonly startMs: number;
    readonly endMs: number;
    /** The cue text with its tags, or '' for a cue that has none (a metadata cue). */
    readonly text: string;
}
export interface NativeCueSourceOptions {
    /**
     * The host whose overlay shows these cues. While its overlay is visible the browser's own
     * rendering of the track is hidden, and where the overlay is not visible (native fullscreen,
     * PiP, AirPlay) it shows again, so the cues are never drawn twice or not at all. Without a host
     * the source only reads.
     */
    readonly host?: VideoHost;
}
type Listener = () => void;
export declare class NativeCueSource {
    readonly track: TextTrack;
    private readonly listeners;
    private readonly cached;
    private readonly onCueChange;
    private release;
    private readonly previousMode;
    private destroyed;
    private constructor();
    /** Throws `invalid-argument` for a track that is not subtitles or captions. */
    static create(track: TextTrack, options?: NativeCueSourceOptions): NativeCueSource;
    /** The language tag of the track, which is the one this source renders. */
    get language(): string;
    /**
     * Reads the cues the track has now. A player adds cues while it loads segments and the browser
     * sends no event for that, so read again after a seek or when the active cues change.
     */
    read(): readonly NativeCue[];
    /** Called when the set of active cues changes (the `cuechange` event of the track). */
    onChange(listener: Listener): () => void;
    /** Gives the track back: the native rendering is no longer hidden and the old mode returns. */
    destroy(): void;
}
export {};
