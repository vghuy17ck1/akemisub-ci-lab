import type { CaptionCue, CaptionRegion } from './cue.js';
/** Shared read position for the collect algorithms. */
export interface Cursor {
    input: string;
    pos: number;
}
export declare function isAsciiWhitespace(c: number): boolean;
export declare function skipWhitespace(cursor: Cursor): void;
/** Collect a WebVTT timestamp. Returns seconds, or -1 on failure. */
export declare function collectTimestamp(cursor: Cursor): number;
/** Parses a whole string as a timestamp with nothing after it. Returns -1 on failure. */
export declare function parseTimestamp(input: string): number;
/** Parse a percentage string. Returns 0..100, or -1 on failure. */
export declare function parsePercentage(input: string): number;
export declare function splitOnSpaces(input: string): string[];
export type SettingProblem = (kind: 'bad' | 'unknown', setting: string) => void;
/** Parse the WebVTT cue settings. `regions` is searched from the end for `region:`. */
export declare function parseCueSettings(input: string, regions: readonly CaptionRegion[], cue: CaptionCue, problem: SettingProblem): void;
/** Collect WebVTT cue timings and settings. Returns false when the timings are invalid. */
export declare function parseTimingsAndSettings(line: string, regions: readonly CaptionRegion[], cue: CaptionCue, problem: SettingProblem): boolean;
/** Collect WebVTT region settings into `region`. */
export declare function parseRegionSettings(input: string, region: CaptionRegion, problem: SettingProblem): void;
