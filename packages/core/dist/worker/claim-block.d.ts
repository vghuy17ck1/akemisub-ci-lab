/** The most parties of a pool, the layout worker among them. */
export declare const MAX_CLAIM_PARTIES = 8;
export interface ClaimBuffers {
    readonly id: number;
    readonly capacity: number;
    readonly ints: SharedArrayBuffer;
}
export declare class ClaimBlock {
    private static nextId;
    readonly id: number;
    readonly capacity: number;
    readonly buffers: ClaimBuffers;
    private readonly ints;
    private readonly claim;
    private readonly start;
    private readonly length;
    private readonly micros;
    private readonly order;
    private readonly slot;
    private readonly language;
    private units;
    private placed;
    private party;
    constructor(buffers: ClaimBuffers | number);
    /** The id of the frame the block holds, which a helper checks before it claims. */
    get frame(): number;
    get unitCount(): number;
    /** @frameLoop */
    unitMicros(unit: number): number;
    /** Starts a frame of `parties` queues with no units. The helpers have not been asked yet. @frameLoop */
    begin(frame: number, parties: number): void;
    /** Gives the event at `position` of the frame's list its slot in the arena and its language. @frameLoop */
    setEvent(position: number, slot: number, language: number): void;
    /** Starts the queue of `party`, which takes the units added until the next queue. @frameLoop */
    beginQueue(party: number): void;
    /** Starts a unit of the queue, predicted to take `micros`. @frameLoop */
    beginUnit(micros: number): void;
    /** Adds `micros` to the time predicted for the last unit and its queue, for events batched into it. @frameLoop */
    growUnit(micros: number): void;
    /** Adds the event at `position` of the frame's list to the last unit. @frameLoop */
    addEvent(position: number): void;
    /** Ends the frame's units. The helpers are asked after this. @frameLoop */
    seal(): void;
    /** @frameLoop */
    private endQueue;
    /** The party that has unit `u`, or -1 for nobody. */
    claimedBy(u: number): number;
    /** The position of event `k` of unit `u` in the frame's list. @frameLoop */
    positionOf(u: number, k: number): number;
    /** The events of unit `u`. @frameLoop */
    eventsOf(u: number): number;
    /** @frameLoop */
    slotOf(position: number): number;
    /** @frameLoop */
    languageOf(position: number): number;
}
/** One party's side of the claims: its place in its own queue. */
export declare class Claimer {
    private readonly block;
    private readonly ints;
    private readonly claim;
    private readonly micros;
    private party;
    private cursor;
    private end;
    private frame;
    /** Units this party took from the end of another queue in the frame. */
    steals: number;
    stealFirst: boolean;
    constructor(block: ClaimBlock);
    /** Starts claiming for `party` in the block's frame. False when the frame is not `frame`. @frameLoop */
    begin(party: number, frame: number): boolean;
    /** The next unit this party has, or -1 when there is none left. @frameLoop */
    next(): number;
    /** @frameLoop */
    private steal;
}
