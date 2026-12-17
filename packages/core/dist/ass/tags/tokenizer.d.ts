import type { ParseWarningEvent } from '../../errors/events.js';
import { type AssTrack } from '../model.js';
import { type PackedAssStyles } from './pack-styles.js';
export declare const EFF_NONE = 0;
export declare const EFF_BANNER = 1;
export declare const EFF_SCROLL = 2;
export interface TokenizeAssOptions {
    /** Tokenize an event on its first `ensureEvent`, not all at load. */
    readonly lazy?: boolean;
    /** For a lazy program of which only some events are drawn: op buffers start small and grow. */
    readonly sparse?: boolean;
    readonly onWarning?: ((warning: ParseWarningEvent) => void) | undefined;
}
export interface AssTagProgram {
    readonly playResX: number;
    readonly playResY: number;
    readonly wrapStyle: number;
    readonly styles: PackedAssStyles;
    /** Styles with the user override applied, for events that are not positioned. Null when none. */
    overrideStyles: PackedAssStyles | null;
    /** ASS_OVERRIDE_BIT_* flags that are enabled. */
    selectiveOverrides: number;
    readonly strings: readonly string[];
    readonly maxEventGlyphs: number;
    readonly eventCount: number;
    /** The chunk with each event's ops. `eventOpStart` and `eventOpEnd` count within it. */
    readonly eventOpChunk: Int32Array;
    /** First op of each event, or -1 while a lazy program has not tokenized it. */
    readonly eventOpStart: Int32Array;
    readonly eventOpEnd: Int32Array;
    readonly eventStartMs: Float64Array;
    readonly eventDurationMs: Int32Array;
    readonly eventStyleIndex: Int32Array;
    readonly eventHasHardOverrides: Uint8Array;
    readonly eventEffectKind: Uint8Array;
    readonly eventEffectScrollDir: Uint8Array;
    readonly eventEffectDelay: Int32Array;
    readonly eventEffectY0: Int32Array;
    readonly eventEffectY1: Int32Array;
    /** Ops of all events. */
    readonly opCount: number;
    readonly opChunks: readonly AssOpChunk[];
    /** Tokenizes the event unless that was done. Call before reading its ops or hard-override flag. */
    ensureEvent(eventIndex: number): void;
    /** Reads an event again after the track's fields for it changed. */
    readEvent(eventIndex: number): void;
    /** Drops the ops and strings of every event. */
    dropEvents(): void;
    getString(id: number): string;
    internString(str: string): number;
}
interface ParsedEffectInfo {
    readonly kind: number;
    readonly scrollDir: number;
    readonly delay: number;
    readonly y0: number;
    readonly y1: number;
}
export declare function parseTransitionEffect(effect: string): ParsedEffectInfo;
/** The ops of whole events: the ops of one event are not split over two chunks. */
export declare class AssOpChunk {
    count: number;
    readonly capacity: number;
    readonly opCode: Uint8Array;
    readonly opNargs: Uint8Array;
    readonly opFlags: Uint8Array;
    readonly opI0: Int32Array;
    readonly opI1: Int32Array;
    readonly opI2: Int32Array;
    readonly opI3: Int32Array;
    readonly opF0: Float64Array;
    readonly opF1: Float64Array;
    readonly opF2: Float64Array;
    readonly opF3: Float64Array;
    constructor(capacity: number);
    /** Replaces the ops with `from`'s in `[start, from.count)`. */
    take(from: AssOpChunk, start: number): void;
}
export declare function tokenizeAssTrack(track: AssTrack, options?: TokenizeAssOptions): AssTagProgram;
export {};
