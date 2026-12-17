import type { NativeCue } from './native-cue.js';
export interface CueWindowOptions {
    /** Seconds of past kept on the track. Default 10. */
    readonly behindSeconds?: number;
    /** Seconds ahead of the time kept on the track. Default 60. */
    readonly aheadSeconds?: number;
    /** The most cues one step adds, and the most it removes. Default 200. */
    readonly batchSize?: number;
}
export interface CueWindowStep {
    /** Indexes into the cue list. */
    readonly add: readonly number[];
    readonly remove: readonly number[];
    /** False when the batch size cut the step short and another step is due. */
    readonly done: boolean;
}
export declare class CueWindow {
    private readonly starts;
    private readonly ends;
    private readonly maxEnds;
    private readonly behind;
    private readonly ahead;
    private readonly batch;
    private readonly held;
    private anchor;
    private pending;
    /** `cues` must be sorted by start time. */
    constructor(cues: readonly Pick<NativeCue, 'start' | 'end'>[], options?: CueWindowOptions);
    /** The indexes the track holds now. */
    get heldCount(): number;
    has(index: number): boolean;
    /** True when the time left the middle of the window, or a step is still due. */
    needsStep(time: number): boolean;
    /** The caller emptied the track. */
    clear(): void;
    step(time: number): CueWindowStep;
    private firstIndex;
    private firstIndexAfter;
}
