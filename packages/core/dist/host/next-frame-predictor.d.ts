/** `nextMs` when there is no guess. */
export declare const NO_NEXT_MS = -1;
export declare class NextFramePredictor {
    /** The average time between the frames in the window, in ms. 0 until there are enough. */
    periodMs: number;
    private readonly times;
    private count;
    private newest;
    private lastGuess;
    private seekPeriodMs;
    private oddSpacings;
    private quickStart;
    /**
     * Forgets the frames and the period, after a change of rate.
     * @frameLoop
     */
    reset(): void;
    /** @frameLoop */
    private forgetRate;
    /**
     * Forgets the frames, after a seek or a pause, and keeps the period to check the next frames
     * against, so a few of them are enough to guess again.
     * @frameLoop
     */
    seek(): void;
    /**
     * Adds the time of a presented frame, in ms. Returns the time the next frame is expected at, in
     * ms, or NO_NEXT_MS while the rate is not steady or the rounding leaves two possible times.
     * @frameLoop
     */
    next(ms: number): number;
    /** @frameLoop */
    private guess;
    /** @frameLoop */
    private oddSpacing;
    /** @frameLoop */
    private standardPeriod;
    /** @frameLoop */
    private at;
    /** @frameLoop */
    private allWhole;
    /** @frameLoop */
    private nextWholeMs;
}
