export declare class EventGate {
    static readonly DEFAULT_MS = 6;
    private static readonly HEAVY_FRAMES;
    private static readonly CALM_FRAMES;
    /** Opens over this many milliseconds a frame, and closes under half of it. */
    budgetMs: number;
    open: boolean;
    private run;
    /** Takes what the last frame would cost one thread. @frameLoop */
    add(ms: number): void;
    /** For a frame that is clearly heavy before it is drawn. */
    openNow(): void;
    reset(): void;
}
