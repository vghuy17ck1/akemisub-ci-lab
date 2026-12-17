import { type AssTagProgram } from '../ass/tags/tokenizer.js';
import type { FontDesc } from './font-set.js';
export interface FontUse {
    readonly desc: FontDesc;
    readonly startMs: number;
    readonly endMs: number;
    /** Code points drawn with this description in the event, sorted and unique. */
    readonly codepoints: readonly number[];
}
/** Key equal for font descriptions that libass's font cache treats as one ASS_Font. */
export declare function fontDescKey(desc: FontDesc): string;
/**
 * Reads the font tags of every event once and lists the font descriptions its glyphs use,
 * in event start order. Font tags do not animate, so one pass shows every description.
 * `eventLanguage` is the id per event from `eventLanguages`, so prefetch loads the faces layout will use.
 */
export declare function collectFontUses(program: AssTagProgram, eventLanguage?: Uint8Array): FontUse[];
/**
 * The font uses of a script, found for the events that overlap a time range when it is asked for.
 * An event is scanned once. A far seek or a long script costs only the events around the playhead.
 */
export declare class FontUseIndex {
    private readonly scanner;
    private readonly cache;
    private readonly byStart;
    private readonly startMs;
    private readonly endMs;
    constructor(program: AssTagProgram, eventLanguage?: Uint8Array);
    /** The uses of the events overlapping [fromMs, toMs), in start order. */
    between(fromMs: number, toMs: number): FontUse[];
    /** The position in start order of the first event that starts after `ms`. @frameLoop */
    firstStartAfter(ms: number): number;
    /** The event at `position` in start order, -1 past the last. @frameLoop */
    eventInStartOrder(position: number): number;
    /** Scans the events of the range in slices of about `sliceMs`, so that `between` then finds them. */
    prepare(fromMs: number, toMs: number, sliceMs: number): Promise<void>;
    private eventUses;
}
