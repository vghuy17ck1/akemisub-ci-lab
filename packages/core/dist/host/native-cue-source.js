// Reads the cues of a native TextTrack: a <track> element, a track hls.js or dash.js filled, or a
// track the browser made for native HLS. The source never creates, selects or removes tracks of
// the player, and it does not touch the TTML layer dash.js draws itself.
import { AkemiSubError } from '../errors/akemisub-error.js';
export class NativeCueSource {
    track;
    listeners = new Set();
    cached = [];
    onCueChange = () => {
        for (const listener of this.listeners)
            listener();
    };
    release;
    previousMode;
    destroyed = false;
    constructor(track, host) {
        this.track = track;
        this.previousMode = track.mode;
        // cues are only loaded while the track is not disabled; showing lets the browser draw them
        // where the overlay is not on screen
        if (host) {
            if (track.mode !== 'showing')
                track.mode = 'showing';
            this.release = host.holdNativeCues();
        }
        else if (track.mode === 'disabled') {
            track.mode = 'hidden';
        }
        track.addEventListener('cuechange', this.onCueChange);
    }
    /** Throws `invalid-argument` for a track that is not subtitles or captions. */
    static create(track, options = {}) {
        if (track.kind !== 'subtitles' && track.kind !== 'captions') {
            throw new AkemiSubError('invalid-argument', 'a native cue source needs a subtitles or captions track', {
                details: { kind: track.kind },
            });
        }
        return new NativeCueSource(track, options.host);
    }
    /** The language tag of the track, which is the one this source renders. */
    get language() {
        return this.track.language;
    }
    /**
     * Reads the cues the track has now. A player adds cues while it loads segments and the browser
     * sends no event for that, so read again after a seek or when the active cues change.
     */
    read() {
        const cues = this.track.cues;
        const out = this.cached;
        out.length = 0;
        if (!cues)
            return out;
        for (let i = 0; i < cues.length; i++) {
            const cue = cues[i];
            out.push({
                id: cue.id,
                startMs: Math.round(cue.startTime * 1000),
                endMs: Math.round(cue.endTime * 1000),
                text: 'text' in cue ? String(cue.text) : '',
            });
        }
        return out;
    }
    /** Called when the set of active cues changes (the `cuechange` event of the track). */
    onChange(listener) {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }
    /** Gives the track back: the native rendering is no longer hidden and the old mode returns. */
    destroy() {
        if (this.destroyed)
            return;
        this.destroyed = true;
        this.track.removeEventListener('cuechange', this.onCueChange);
        this.release?.();
        this.release = undefined;
        this.listeners.clear();
        if (this.track.mode !== this.previousMode)
            this.track.mode = this.previousMode;
    }
}
