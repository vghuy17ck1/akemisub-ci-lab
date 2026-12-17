import type { AssTrack } from '../ass/model.js';
import type { CpuRenderer } from '../render/cpu-renderer.js';
/** The memory of an arena. Sending it to another thread shares it. */
export interface SharedEventBuffers {
    /** Changes when the arena is made again, bigger. */
    readonly id: number;
    readonly ints: SharedArrayBuffer;
    readonly times: SharedArrayBuffer;
    readonly spans: SharedArrayBuffer;
    readonly bytes: SharedArrayBuffer;
}
declare function isolated(): boolean;
/** True when the page can share memory between its workers. */
export declare const sharedEventsAvailable: typeof isolated;
/** The events of the frames drawn lately, written by the layout worker. */
export declare class SharedEventArena {
    /** The bytes of text an arena holds, until a frame has more. */
    static readonly DEFAULT_BYTES: number;
    private static nextId;
    readonly capacity: number;
    buffers: SharedEventBuffers;
    /** Changes when the events are dropped. Parties drop what they read from an older one. */
    generation: number;
    /** Times the events were dropped to make room. */
    resets: number;
    private ints;
    private times;
    private spans;
    private bytes;
    private used;
    private count;
    private readonly slotOf;
    private readonly encoder;
    private readonly scratch;
    /** The bytes of text and effect of every event of the track, counted up to `most`. */
    static textBytes({ events, strings }: AssTrack, most: number): number;
    private static utf8Length;
    constructor(capacity: number, bytes?: number);
    private static allocate;
    private views;
    /** The bytes of text the arena can hold. */
    get byteCapacity(): number;
    /** Events in the arena now. */
    get size(): number;
    /**
     * Puts the events of one frame in the arena and gives their slots. Every list is placed in the
     * same generation: when they do not fit, the arena is emptied first (or made bigger, for one
     * event bigger than the arena), so a slot of this call is good until the next call.
     * `slots[p]` and `languages[p]` get the slot and the fallback language of each event of part p.
     */
    place(renderer: CpuRenderer, parts: readonly SharedEventPart[]): void;
    private empty;
    private tryPlace;
    private write;
    private append;
}
/** A list of events of a frame to place, and where their slots go. */
export interface SharedEventPart {
    events: Int32Array;
    count: number;
    slots: Int32Array;
    languages: Uint8Array;
}
/** What a party that draws has read of an arena. */
export declare class SharedEventReader {
    private buffers;
    private ints;
    private times;
    private spans;
    private bytes;
    private readonly stamp;
    private generation;
    private readonly fresh;
    private scratch;
    private readonly decoder;
    constructor(buffers: SharedEventBuffers, capacity: number);
    private view;
    /** The arena was made again. */
    attach(buffers: SharedEventBuffers): void;
    /** The slots `read` filled, in order, up to the count it returned. */
    get filled(): Int32Array;
    /**
     * Copies the events in `slots` that this reader has not read in `generation` into the slots of
     * `track`. Returns how many, listed in `filled`. A new generation forgets all it read before.
     */
    read(track: AssTrack, slots: Int32Array, generation: number): number;
    private decode;
}
export {};
