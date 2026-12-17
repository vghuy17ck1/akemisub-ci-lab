import type { AssTrack } from '../ass/index.js';
import type { ClaimBlock } from './claim-block.js';
export declare class EventShares {
    private static readonly SLACK;
    private static readonly OUTWEIGHS;
    private static readonly EVENT_MS;
    private static readonly TINY_MS;
    private static readonly BATCH_EVENTS;
    private static readonly KEY_RANGE;
    /** A text over this predicted time is split into units of one event, when claims share it. */
    static readonly UNIT_SPLIT_MS = 3;
    private static readonly KEY_CHARS;
    maxGroups: number;
    /**
     * Costs an event at least its guess in `predict` and `assign`, for the first frame after a seek:
     * the group of an event was last drawn from caches that are cold now. Learned costs stay as they are.
     */
    atLeastGuess: boolean;
    /** The party of each event of the last `assign`, by position: 0 is the layout worker. */
    party: Uint8Array<ArrayBuffer>;
    private cost;
    private guessed;
    private group;
    private readonly groups;
    private assigned;
    private lastMs;
    private owner;
    private groupMs;
    private present;
    private textMs;
    private order;
    private load;
    private given;
    private speed;
    private guesses;
    private readonly track;
    private readonly guess;
    /** By position in the list of the last `buildUnits`: 1 for an event that is in a unit. */
    unitEvents: Uint8Array<ArrayBuffer>;
    private unitOf;
    private unitParty;
    private unitMs;
    private unitFirst;
    private unitLast;
    private unitSize;
    private nextOf;
    private unitKeys;
    constructor(track: AssTrack, height: number);
    /** @frameLoop */
    record(ev: number, ms: number): void;
    /** The predicted time of drawing `list[0, count)`. */
    predict(list: Int32Array, count: number): number;
    /** True when no cost of `list[0, count)` is a guess, after `predict`. */
    measuredOnly(list: Int32Array, count: number): boolean;
    /** The most characters of text in one event of `list[0, count)` that was not seen before. */
    longestUnseen(list: Int32Array, count: number): number;
    /** Takes the time of a frame that drew `list[0, count)` as a whole, after `predict`. */
    spread(list: Int32Array, count: number, ms: number): void;
    /** Takes what a party needed for the events of the last `assign`. @frameLoop */
    measured(party: number, ms: number): void;
    private costOf;
    private guessOf;
    /**
     * Fills `party` for `list[0, count)`, spread over all `maxParties`. `layoutMs` is work the
     * layout worker has besides its events. False when there is little to share or one heavy event
     * outweighs the rest: the frame's renderer then draws all of it, with the raster pool.
     */
    assign(list: Int32Array, count: number, maxParties: number, layoutMs: number, budgetMs: number, splitMs?: number): boolean;
    /**
     * Puts the events of the last `assign` in `block`, a queue of units for each party: the events
     * of a group are a unit, the dearest first in each queue, and tiny units are batched. Events
     * that are not in a unit stay with the layout worker. @frameLoop
     */
    buildUnits(list: Int32Array, count: number, block: ClaimBlock): void;
    /** True when `list[0, count)` has enough work outside its largest group for a second party. */
    splittable(list: Int32Array, count: number, budgetMs: number): boolean;
    private gather;
    private spreadSplit;
    /** @frameLoop */
    private least;
    private groupOf;
    private key;
    private forget;
    private grow;
}
