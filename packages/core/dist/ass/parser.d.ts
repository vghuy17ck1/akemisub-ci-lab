import type { ParseWarningCode, ParseWarningEvent } from '../errors/events.js';
import { type AssEventRecord, type AssStyleRecord, AssTrack, type AssYCbCrMatrix } from './model.js';
export declare const ASS_STYLE_FORMAT: string;
export declare const ASS_EVENT_FORMAT = "Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text";
export declare const SSA_STYLE_FORMAT: string;
export declare const SSA_EVENT_FORMAT = "Marked, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text";
export interface ParseAssOptions {
    readonly encoding?: string;
    readonly extractFonts?: boolean;
    readonly onWarning?: (warning: ParseWarningEvent) => void;
}
export interface ParseAssAsyncOptions extends ParseAssOptions {
    readonly signal?: AbortSignal;
    readonly chunkLines?: number;
    /** Longest run between yields, in milliseconds. Default 20. */
    readonly yieldIntervalMs?: number;
}
export declare function parseYCbCrMatrix(str: string, startPos?: number): AssYCbCrMatrix;
export declare function formatLineCompare(fmt1: string, fmt2: string): boolean;
export declare function assLookupStyle(styles: readonly {
    readonly Name: string;
}[], defaultStyle: number, rawName: string, onWarning?: (code: ParseWarningCode, message: string) => void): number;
export declare function parseAss(input: string | Uint8Array, options?: ParseAssOptions): AssTrack;
export declare function parseAssAsync(input: string | Uint8Array, options?: ParseAssAsyncOptions): Promise<AssTrack>;
export type { AssEventRecord, AssStyleRecord };
