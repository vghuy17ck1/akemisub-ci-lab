import type { CaptionCue } from '../cue.js';
export interface TimedItem {
    readonly el: Element;
    /** The last timestamp before the item in the cue text, else the start of the cue. */
    readonly start: number;
}
/** Past and future marks for the nodes of one cue with inline timestamps, by the WebVTT rules. */
export declare class CueTimeline {
    private readonly items;
    private readonly times;
    private applied;
    constructor(items: readonly TimedItem[]);
    /** @frameLoop */
    private count;
    /**
     * Marks `data-past` on the nodes whose timestamp is before `seconds` and `data-future` on those
     * whose timestamp is after it. A node whose timestamp is exactly `seconds` gets neither. Does nothing while
     * `seconds` stays between the same two timestamps. Returns true when marks changed.
     * @frameLoop
     */
    update(seconds: number): boolean;
    /** Forgets what was applied, so the next `update` writes every mark. */
    reset(): void;
}
export interface CueDom {
    /** The element that holds the cue text. */
    readonly element: HTMLElement;
    /** Null for a cue without inline timestamps. */
    readonly timeline: CueTimeline | null;
}
/** Builds the elements of a cue. Text goes in as text nodes, so cue text cannot add markup. */
export declare function buildCueDom(doc: Document, cue: Pick<CaptionCue, 'nodes' | 'id' | 'start'>): CueDom;
