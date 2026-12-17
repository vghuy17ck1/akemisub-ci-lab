import { type CaptionCue, type CaptionRegion, type CaptionStyleRule } from './cue.js';
import type { ParseReporter } from './parse-error.js';
export interface VttConsumer {
    onHeader?(metadata: Readonly<Record<string, string>>): void;
    onRegion?(region: CaptionRegion): void;
    onStyle?(rules: readonly CaptionStyleRule[]): void;
    onCue?(cue: CaptionCue): void;
    report?: ParseReporter;
}
/** Incremental line-by-line WebVTT parser matching W3C WebVTT section 6.1. */
export declare class VttLineParser {
    readonly metadata: Record<string, string>;
    readonly regions: CaptionRegion[];
    readonly styles: CaptionStyleRule[];
    readonly cues: CaptionCue[];
    private readonly consumer;
    private readonly strict;
    private phase;
    private lineNumber;
    private seenCue;
    private blockKind;
    private blockLineCount;
    private blockStartLine;
    private seenArrow;
    private buffer;
    private currentCue;
    private currentRegion;
    private headerEmitted;
    constructor(consumer?: VttConsumer, strict?: boolean);
    pushLine(line: string): void;
    finish(): void;
    private checkSignature;
    private emitHeader;
    private stepHeaderBlock;
    private stepBlock;
    private finalizeBlock;
    private resetBlock;
    private report;
}
