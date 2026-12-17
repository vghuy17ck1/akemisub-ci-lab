import { AkemiSubError, type ErrorEvent } from '../errors/index.js';
import { TimeIndex } from '../timing/index.js';
import type { CaptionCue, CaptionFormat, CaptionRegion, CaptionStyleRule } from './cue.js';
export interface ParseCaptionsOptions {
    /** Defaults to `'vtt'`. */
    readonly format?: CaptionFormat;
    /** In strict mode, the first `parse-error` rejects and cancels the stream. */
    readonly strict?: boolean;
    readonly signal?: AbortSignal;
    /** Chunk processing time budget before yielding to the event loop, in ms. Default 20. */
    readonly yieldIntervalMs?: number;
    readonly onHeader?: (metadata: Readonly<Record<string, string>>) => void;
    readonly onRegion?: (region: CaptionRegion) => void;
    readonly onStyle?: (rules: readonly CaptionStyleRule[]) => void;
    readonly onCue?: (cue: CaptionCue) => void;
    readonly onError?: (event: ErrorEvent) => void;
}
export interface ParsedCaptions {
    readonly format: CaptionFormat;
    readonly metadata: Readonly<Record<string, string>>;
    readonly regions: readonly CaptionRegion[];
    readonly styles: readonly CaptionStyleRule[];
    readonly cues: readonly CaptionCue[];
    readonly errors: readonly AkemiSubError[];
    readonly index: TimeIndex;
}
export declare function buildCueTimeIndex(cues: readonly CaptionCue[]): TimeIndex;
/** Synchronous parse of a full WebVTT or SRT string. */
export declare function parseCaptions(text: string, options?: ParseCaptionsOptions): ParsedCaptions;
/** Streaming parse over a `ReadableStream<string>`, yielding when a slice exceeds budget. */
export declare function parseCaptionStream(stream: ReadableStream<string>, options?: ParseCaptionsOptions): Promise<ParsedCaptions>;
/** Streaming parse over a byte `ReadableStream<Uint8Array>`. */
export declare function parseCaptionByteStream(stream: ReadableStream<Uint8Array>, options?: ParseCaptionsOptions & {
    readonly encoding?: string;
}): Promise<ParsedCaptions>;
