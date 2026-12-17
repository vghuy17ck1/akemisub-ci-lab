import type { FontLane, WorkerFontInput } from './protocol.js';
export declare class FontUnpacker {
    private readonly ask;
    private readonly lanes;
    private readonly waiting;
    private readonly queue;
    private asking;
    private full;
    private dead;
    private nextId;
    /** `ask` has the page make a font worker, which answers through `connect`. */
    constructor(ask: () => void);
    /** A channel to a new font worker, or none when the page makes no more. */
    connect(port: MessagePort | undefined): void;
    /**
     * Takes the font workers the page started with the files of `init`, and returns `fonts` with
     * those files unpacked.
     */
    initFonts(lanes: readonly FontLane[], fonts: readonly WorkerFontInput[]): Promise<readonly WorkerFontInput[]>;
    /** Stops using font workers: callers unpack their files themselves. */
    fail(): void;
    /** The unpacked file, or null when the caller has to unpack it. `data` is left as it is. */
    unpack(data: Uint8Array): Promise<Uint8Array | null>;
    private addLane;
    private pump;
    private expect;
    private settle;
}
