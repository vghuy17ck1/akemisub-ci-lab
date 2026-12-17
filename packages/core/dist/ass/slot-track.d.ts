import { type AssScriptInfo, type AssStyleRecord, AssTrack } from './model.js';
export interface TrackHeader {
    readonly info: AssScriptInfo;
    readonly styles: readonly AssStyleRecord[];
    readonly defaultStyle: number;
    readonly slots: number;
}
/** Events on their way to their slots. */
export interface SlotEvents {
    readonly slots: Int32Array;
    /** `INTS` per event: read order, layer, style and the three margins. */
    readonly ints: Int32Array;
    /** Start and duration of each event. */
    readonly times: Float64Array;
    readonly texts: readonly string[];
    readonly effects: readonly string[];
}
export declare function trackHeader(track: AssTrack, slots: number): TrackHeader;
export declare function slotTrack({ info, styles, defaultStyle, slots }: TrackHeader): AssTrack;
/** The events `list` of `track`, to be put in `slots`. */
export declare function packEvents(track: AssTrack, list: readonly number[], slots: readonly number[]): SlotEvents;
/** Writes the events into their slots of a `slotTrack`. */
export declare function fillSlots(track: AssTrack, added: SlotEvents): void;
