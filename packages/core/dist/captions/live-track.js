// Reads the cues of a live `TextTrack` (hls.js, dash.js, native HLS) as parsed WebVTT, and tells
// when they change. It never sets the mode of the track, so the player keeps its own state.
import { parseCaptions } from './parse-stream.js';
const WATCH_MS = 500;
function timestamp(seconds) {
    const ms = Math.max(0, Math.round(seconds * 1000));
    const pad = (n, width) => String(n).padStart(width, '0');
    return `${pad(Math.floor(ms / 3_600_000), 2)}:${pad(Math.floor(ms / 60_000) % 60, 2)}:${pad(Math.floor(ms / 1000) % 60, 2)}.${pad(ms % 1000, 3)}`;
}
function settings(cue) {
    const parts = [];
    if (cue.vertical)
        parts.push(`vertical:${cue.vertical}`);
    if (cue.line !== 'auto') {
        // Chromium has no `lineAlign` and `positionAlign`
        const align = !cue.lineAlign || cue.lineAlign === 'start' ? '' : `,${cue.lineAlign}`;
        parts.push(`line:${cue.line}${cue.snapToLines ? '' : '%'}${align}`);
    }
    if (cue.position !== 'auto') {
        const align = !cue.positionAlign || cue.positionAlign === 'auto' ? '' : `,${cue.positionAlign}`;
        parts.push(`position:${cue.position}%${align}`);
    }
    if (cue.size !== 100)
        parts.push(`size:${cue.size}%`);
    if (cue.align !== 'center')
        parts.push(`align:${cue.align}`);
    return parts.join(' ');
}
/** The cues of a track as a WebVTT file. Cue text keeps its markup, a blank line in it is cut. */
function trackToVtt(track) {
    let out = 'WEBVTT\n\n';
    const cues = track.cues;
    if (!cues)
        return out;
    for (let i = 0; i < cues.length; i++) {
        const cue = cues[i];
        // other cue kinds (DataCue) have no text
        if (typeof cue.text !== 'string')
            continue;
        const text = cue.text
            .replace(/\r\n?/g, '\n')
            .replace(/\n{2,}/g, '\n')
            .replace(/-->/g, '--&gt;');
        if (text.length === 0)
            continue;
        const id = cue.id.includes('\n') || cue.id.includes('-->') ? '' : cue.id;
        const extra = settings(cue);
        out += `${id ? `${id}\n` : ''}${timestamp(cue.startTime)} --> ${timestamp(cue.endTime)}${extra ? ` ${extra}` : ''}\n${text}\n\n`;
    }
    return out;
}
export function captionsFromTrack(track) {
    return parseCaptions(trackToVtt(track), { format: 'vtt' });
}
/** Calls `onChange` with the new captions when the cues of the track change. */
export class LiveTrackWatcher {
    /** How many times the cues were copied, for tests: a check with no change copies nothing. */
    snapshots = 0;
    track;
    onChange;
    // the cues as last seen, to compare with a plain loop
    cues = [];
    starts = [];
    ends = [];
    texts = [];
    timer = null;
    constructor(track, onChange) {
        this.track = track;
        this.onChange = onChange;
        this.snapshot();
        // Adding a cue fires no event, so the cues are looked at on a timer and when a cue starts
        this.timer = setInterval(this.check, WATCH_MS);
        track.addEventListener('cuechange', this.check);
    }
    /** The cues as they are now. */
    captions() {
        return captionsFromTrack(this.track);
    }
    destroy() {
        if (this.timer !== null)
            clearInterval(this.timer);
        this.timer = null;
        this.track.removeEventListener('cuechange', this.check);
    }
    changed() {
        const list = this.track.cues;
        const count = list?.length ?? 0;
        if (count !== this.cues.length)
            return true;
        for (let i = 0; i < count; i++) {
            const cue = list[i];
            if (cue !== this.cues[i] ||
                cue.startTime !== this.starts[i] ||
                cue.endTime !== this.ends[i] ||
                cue.text !== this.texts[i]) {
                return true;
            }
        }
        return false;
    }
    snapshot() {
        this.snapshots++;
        const list = this.track.cues;
        const count = list?.length ?? 0;
        this.cues = [];
        this.starts = [];
        this.ends = [];
        this.texts = [];
        for (let i = 0; i < count; i++) {
            const cue = list[i];
            this.cues.push(cue);
            this.starts.push(cue.startTime);
            this.ends.push(cue.endTime);
            this.texts.push(cue.text);
        }
    }
    check = () => {
        if (!this.changed())
            return;
        this.snapshot();
        this.onChange(this.captions());
    };
}
