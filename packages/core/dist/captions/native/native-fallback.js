import { CueWindow } from './cue-window.js';
/** Tracks made by this class, one per video: `addTextTrack` tracks cannot be removed again. */
const ownTracks = new WeakMap();
const OWN_TRACK_LABEL = 'AkemiSub';
export function supportsNativeCues(scope = globalThis) {
    return typeof scope.VTTCue === 'function';
}
export class NativeCueFallback {
    /** Cues the browser refused, in the whole life of this fallback. */
    rejected = 0;
    host;
    video;
    provided;
    windowOptions;
    onChange;
    held = new Map();
    regions = new Map();
    stops = [];
    cues = [];
    window = null;
    // asks for the cues of a selected track, the first time a native presentation needs them
    request = null;
    track = null;
    language = '';
    // seconds added to the video time, like the engine's timeOffset: positive shows cues earlier
    offset = 0;
    generation = 0;
    timer;
    release;
    wasActive = false;
    destroyed = false;
    constructor(host, options = {}, onChange = () => { }) {
        this.host = host;
        this.video = host.video;
        this.provided = options.track ?? null;
        this.windowOptions = options;
        this.onChange = onChange;
        const sync = () => this.sync();
        const step = () => this.onTime();
        this.stops.push(host.on('presentation', sync));
        this.video.addEventListener('timeupdate', step);
        this.video.addEventListener('seeked', step);
        this.stops.push(() => {
            this.video.removeEventListener('timeupdate', step);
            this.video.removeEventListener('seeked', step);
        });
        const tracks = this.video.textTracks;
        if (tracks && typeof tracks.addEventListener === 'function') {
            tracks.addEventListener('change', sync);
            this.stops.push(() => tracks.removeEventListener('change', sync));
        }
    }
    /** The track the cues go to, or null before the first selection. */
    get nativeTrack() {
        return this.track;
    }
    /** True while the cues are on the native track in a native presentation. */
    get active() {
        return this.isActive();
    }
    /** The cues on the track now. */
    get heldCount() {
        return this.held.size;
    }
    /** Selects the cues to show natively, replacing the earlier ones. null deselects. */
    setCues(cues, language = '') {
        if (this.destroyed || !supportsNativeCues())
            return;
        this.generation++;
        this.clearTrack();
        this.regions.clear();
        this.request = null;
        this.cues = cues ?? [];
        this.window = cues === null ? null : new CueWindow(this.cues, this.windowOptions);
        this.language = language;
        if (cues !== null && this.provided === null && this.track === null)
            this.track = this.makeTrack();
        this.sync();
    }
    /**
     * Selects a track whose cues are not made yet. `request` is called once, when a native
     * presentation first needs them, and should answer with `setCues`.
     */
    setCuesOnDemand(request, language = '') {
        if (this.destroyed || !supportsNativeCues())
            return;
        this.generation++;
        this.clearTrack();
        this.regions.clear();
        this.cues = [];
        this.window = null;
        this.request = request;
        this.language = language;
        if (this.provided === null && this.track === null)
            this.track = this.makeTrack();
        this.sync();
    }
    /** Moves the cues to another track of the player, or back to a track made here (null). */
    setProvidedTrack(track) {
        if (this.destroyed || track === this.provided)
            return;
        this.generation++;
        clearTimeout(this.timer);
        // the cues come off the old track while it is still the target
        this.clearTrack();
        this.release?.();
        this.release = undefined;
        this.provided = track;
        if (track === null && this.selected && this.track === null)
            this.track = this.makeTrack();
        this.sync();
    }
    /** Moves the cues like the engine's `timeOffset`, in ms. Positive shows them earlier. */
    setTimeOffset(ms) {
        const seconds = ms / 1000;
        if (this.destroyed || seconds === this.offset)
            return;
        this.offset = seconds;
        this.generation++;
        this.clearTrack();
        this.sync();
    }
    /** Empties an own track and leaves it disabled. The track itself stays on the video. */
    destroy() {
        if (this.destroyed)
            return;
        this.destroyed = true;
        this.request = null;
        this.generation++;
        clearTimeout(this.timer);
        for (const stop of this.stops.splice(0))
            stop();
        this.clearTrack();
        this.release?.();
        this.release = undefined;
        if (this.provided === null && this.track !== null)
            this.track.mode = 'disabled';
    }
    get native() {
        return !this.host.state.overlayVisible;
    }
    get selected() {
        return this.window !== null || this.request !== null;
    }
    get live() {
        if (this.window === null)
            return false;
        if (this.provided === null)
            return true;
        return this.native && this.provided.mode !== 'disabled';
    }
    isActive() {
        return this.native && this.live;
    }
    makeTrack() {
        const existing = ownTracks.get(this.video);
        if (existing)
            return existing;
        const track = this.video.addTextTrack('subtitles', OWN_TRACK_LABEL, this.language);
        ownTracks.set(this.video, track);
        return track;
    }
    sync() {
        if (this.destroyed)
            return;
        const target = this.provided ?? this.track;
        // The player's own track keeps the overlay's text off the screen while the overlay shows
        if (this.provided !== null && this.selected) {
            this.release ??= this.host.holdNativeCues();
        }
        else {
            this.release?.();
            this.release = undefined;
        }
        if (target !== null && this.provided === null) {
            const wanted = !this.selected ? 'disabled' : this.native ? 'showing' : 'hidden';
            if (target.mode !== wanted) {
                target.mode = wanted;
                if (wanted === 'showing')
                    this.rewriteCues();
            }
        }
        const request = this.request;
        if (request !== null && this.native && (this.provided?.mode ?? 'showing') !== 'disabled') {
            this.request = null;
            request();
        }
        if (this.live) {
            this.pump();
        }
        else {
            this.generation++;
            clearTimeout(this.timer);
            this.clearTrack();
        }
        const active = this.isActive();
        if (active !== this.wasActive) {
            this.wasActive = active;
            this.onChange(active);
        }
    }
    onTime() {
        if (this.window === null || !this.live)
            return;
        if (this.window.needsStep(this.video.currentTime + this.offset))
            this.pump();
    }
    pump() {
        const window = this.window;
        const track = this.provided ?? this.track;
        if (window === null || track === null)
            return;
        clearTimeout(this.timer);
        const generation = this.generation;
        const run = () => {
            if (generation !== this.generation || this.destroyed)
                return;
            const step = window.step(this.video.currentTime + this.offset);
            for (const index of step.remove) {
                const cue = this.held.get(index);
                if (cue !== undefined)
                    track.removeCue(cue);
                this.held.delete(index);
            }
            for (const index of step.add) {
                const cue = this.toVttCue(this.cues[index]);
                if (cue === null) {
                    this.rejected++;
                    continue;
                }
                track.addCue(cue);
                this.held.set(index, cue);
            }
            if (!step.done)
                this.timer = setTimeout(run, 0);
        };
        run();
    }
    clearTrack() {
        const track = this.provided ?? this.track;
        if (track !== null)
            for (const cue of this.held.values())
                track.removeCue(cue);
        this.held.clear();
        this.window?.clear();
    }
    // WebKit hands the cues of a track that was turned on back to the media element only when its
    // <track> loaded, so they are listed but not drawn. Adding a cue it already has does nothing,
    // so each one is removed before it is added again (the workaround in Video.js's hls.js adapter).
    rewriteCues() {
        const track = this.provided ?? this.track;
        if (track === null)
            return;
        for (const cue of this.held.values()) {
            track.removeCue(cue);
            track.addCue(cue);
        }
    }
    toVttCue(source) {
        try {
            const cue = new VTTCue(source.start - this.offset, source.end - this.offset, source.text);
            cue.snapToLines = source.snapToLines;
            cue.line = source.line;
            cue.lineAlign = source.lineAlign;
            cue.positionAlign = source.positionAlign;
            cue.position = source.position;
            cue.size = source.size;
            cue.align = source.align;
            cue.vertical = source.vertical;
            if (source.region !== null)
                cue.region = this.regionFor(source.region);
            return cue;
        }
        catch {
            return null;
        }
    }
    regionFor(source) {
        let region = this.regions.get(source.id);
        if (region === undefined) {
            region = new VTTRegion();
            region.id = source.id;
            region.width = source.width;
            region.lines = source.lines;
            region.regionAnchorX = source.regionAnchorX;
            region.regionAnchorY = source.regionAnchorY;
            region.viewportAnchorX = source.viewportAnchorX;
            region.viewportAnchorY = source.viewportAnchorY;
            region.scroll = source.scroll;
            this.regions.set(source.id, region);
        }
        return region;
    }
}
