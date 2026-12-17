import type { AssTrack } from '../../ass/model.js';
import { type NativeCue } from './native-cue.js';
/** What `filter` gets to see of an event. `text` is the plain text. */
export interface AssNativeEvent {
    readonly start: number;
    readonly end: number;
    readonly text: string;
    readonly layer: number;
    readonly style: string;
    readonly actor: string;
    readonly effect: string;
}
export interface AssCueOptions {
    /** Skip events with `\pos`, `\move` or `\org`. Default true. */
    readonly skipPositioned?: boolean;
    /** Skip events that draw with `\p`. Default true. */
    readonly skipDrawings?: boolean;
    /** Skip events with the same start, end and text, which typesetters use for glow. Default true. */
    readonly dedupe?: boolean;
    /** Skip events on this layer and above. Default: none. */
    readonly minLayer?: number;
    /** Skip events of these styles, by name (case does not matter) or by pattern. Default: none. */
    readonly skipStyles?: readonly (string | RegExp)[];
    /** Return false to skip an event. Runs last, on events that passed the other rules. */
    readonly filter?: (event: AssNativeEvent) => boolean;
    /** Time slice before the conversion yields to the event loop, in ms. Default 20. */
    readonly yieldIntervalMs?: number;
    readonly signal?: AbortSignal;
}
export interface AssCueSkipped {
    positioned: number;
    drawings: number;
    layer: number;
    style: number;
    filtered: number;
    empty: number;
    duplicate: number;
}
export interface AssCueResult {
    /** Sorted by start time. */
    readonly cues: readonly NativeCue[];
    readonly skipped: Readonly<AssCueSkipped>;
    /** Events in the script. */
    readonly total: number;
}
export interface StrippedText {
    text: string;
    positioned: boolean;
    drawing: boolean;
    /** libass alignment (horizontal 1 to 3, plus 4 for top or 8 for middle), 0 when not set. */
    alignment: number;
}
/**
 * The plain text of an event: override blocks dropped, `\N` as a line break. `\n` is a line break
 * only in wrap style 2 and a space otherwise (libass `get_next_char`).
 */
export declare function stripAssText(raw: string, scriptWrapStyle?: number): StrippedText;
/**
 * Converts the events of a parsed script. Comment lines are not in a parsed script, so they never
 * show up here. Yields to the event loop so a script of tens of thousands of events does not block.
 */
export declare function assToNativeCues(track: AssTrack, options?: AssCueOptions): Promise<AssCueResult>;
