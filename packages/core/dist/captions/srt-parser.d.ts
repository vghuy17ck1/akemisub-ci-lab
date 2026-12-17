import { type CaptionCue, type CueNode } from './cue.js';
import type { ParseReporter } from './parse-error.js';
export interface SrtConsumer {
    onCue?(cue: CaptionCue): void;
    report?: ParseReporter;
}
/** Maps ASS numpad alignment 1..9 onto VTTCue-compatible line, position and align. */
export declare function applyNumpadAlignment(cue: CaptionCue, alignment: number): void;
/** Extracts leading `{\anN}`, strips `{...}` blocks, and parses SRT tags into `CueNode`s. */
export declare function parseSrtCueText(raw: string, cue: CaptionCue): CueNode[];
/** Incremental line-by-line SRT parser. Handles missing blank lines and comma or dot ms. */
export declare class SrtLineParser {
    readonly cues: CaptionCue[];
    private readonly consumer;
    private lineNumber;
    private currentCue;
    private textLines;
    private pendingId;
    private pendingIdLine;
    constructor(consumer?: SrtConsumer);
    pushLine(rawLine: string): void;
    finish(): void;
    private flushCue;
}
