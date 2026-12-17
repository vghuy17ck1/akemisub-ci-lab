import { type ParsedCaptions } from './parse-stream.js';
export declare function captionsFromTrack(track: TextTrack): ParsedCaptions;
/** Calls `onChange` with the new captions when the cues of the track change. */
export declare class LiveTrackWatcher {
    /** How many times the cues were copied, for tests: a check with no change copies nothing. */
    snapshots: number;
    private readonly track;
    private readonly onChange;
    private cues;
    private starts;
    private ends;
    private texts;
    private timer;
    constructor(track: TextTrack, onChange: (captions: ParsedCaptions) => void);
    /** The cues as they are now. */
    captions(): ParsedCaptions;
    destroy(): void;
    private changed;
    private snapshot;
    private readonly check;
}
