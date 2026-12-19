import type { FontStore } from '../fonts/font-store.js';
import type { CpuRenderer } from '../render/cpu-renderer.js';
import type { FramePlan } from '../render/frame-plan.js';
import { CostPass } from './cost-pass.js';
import { EventGate } from './event-gate.js';
import type { HelperReply, HelperRequest } from './event-protocol.js';
/** The workers that can draw events. */
export interface HelperPool {
    readonly size: number;
    readonly started: boolean;
    start(): void;
    /** Ends the workers, when the pool can. A later `start` makes new ones. */
    stop?(): void;
    /** Jobs that came back, when the pool counts them. */
    readonly completed?: number;
    /** Rejects when the worker cannot do it. */
    request(worker: number, message: HelperRequest, transfer: Transferable[]): Promise<HelperReply>;
}
/** Totals since creation, for measuring in a browser. */
export interface HelperCounts {
    frames: number;
    sharedFrames: number;
    /** Times a track got helpers, and times they dropped it, which isolated pages do not do. */
    loads: number;
    unloads: number;
    /** Times the gate opened before a frame was drawn. */
    earlyOpens: number;
    /** Loads for a first frame with a very long new event, shared as soon as they were ready. */
    giantLoads: number;
    /** Times sharing stopped for a while because it did not pay. */
    backoffs: number;
    /** Draws that warmed a helper on a track that may have heavy frames. */
    warms: number;
    /** Events sent to helpers, and times a helper's slots were emptied. */
    sentEvents: number;
    resets: number;
    /** Time of the shared frames, from the first font lookup to the finished plan. */
    sharedMs: number;
    /** Drawing time and events by party: the frame's renderer first, then each helper. */
    partyMs: number[];
    partyEvents: number[];
    /** The frame's renderer's other work in shared frames: lookups, merging and presenting. */
    layoutOtherMs: number;
    /**
     * The last `LOG_FRAMES` frames, `logged % LOG_FRAMES` written last: media time, render time,
     * predicted cost (-1 unknown), a `FRAME_*` state and the helpers asked.
     */
    log?: Float64Array;
    logged: number;
}
export declare const LOG_FRAMES = 512;
export declare class EventDispatcher {
    private static readonly EARLY;
    private static readonly HEAVY;
    private static readonly OBSERVE_MS;
    private static readonly RUN;
    private static readonly WINDOW_MS;
    private static readonly SEEK_MS;
    private static readonly QUIET_MS;
    private static readonly WARM_CAP_MS;
    private static readonly PAYS;
    private static readonly SLOW_RUN;
    private static readonly BACKOFF_MS;
    private static readonly WAKE_BUDGETS;
    private static readonly LIGHT_MS;
    private static readonly MANY_EVENTS;
    private static readonly GIANT_EVENT_CHARS;
    readonly counts: HelperCounts;
    /** Events that helpers drew since creation. */
    drawnEvents: number;
    /** Events the frame's renderer drew while helpers drew others. */
    ownEvents: number;
    readonly gate: EventGate;
    /** The time a frame may take before its events are shared with helpers. */
    setBudget(ms: number): void;
    /** The events a helper can hold. Read when it gets a track. */
    slotCapacity: number;
    /** Events go to helpers in shared memory: set on isolated pages. Read when a helper gets a track. */
    sharedEvents: boolean;
    /** The bytes of event text the arena holds. Read when it is made. */
    arenaBytes: number;
    tinyEventMs: number;
    /** Loads and warms helpers when idle for a track that may have heavy frames, once a frame was slow. Tests of other rules turn it off. */
    idleLoad: boolean;
    /** The time one idle step of the cost pass works. */
    costSliceMs: number;
    /** Called when idle work can go on, after helpers have loaded. */
    onIdleWork: (() => void) | null;
    giantBudgets: number;
    wakeMs: number;
    private readonly pool;
    private readonly fonts;
    private sharedFaces;
    private arena;
    private arenaFor;
    private arenaResets;
    claimTest: 'layout-nothing' | 'steal-first' | 'nothing-after-wake' | undefined;
    /** Throws when a frame's units were not drawn exactly once. For tests. */
    verifyClaims: boolean;
    private claimBlock;
    private claimer;
    private claiming;
    private frameId;
    private readonly claimPart;
    private ownUnits;
    private ownCount;
    private replayAt;
    private wakeRenderer;
    private wakeTime;
    private wakeStart;
    private wakeNext;
    private drawStart;
    private unitsMicros;
    private drawnMicros;
    private unitPosition;
    private seen;
    private replyFailed;
    private masks;
    private readonly helpers;
    private readonly ready;
    private readonly asked;
    private askedCount;
    private readonly replies;
    private readonly drawn;
    private readonly claimed;
    private readonly source;
    private readonly claimSource;
    private current;
    private shares;
    private pass;
    private seekFrame;
    private wanted;
    private observed;
    private readonly heavy;
    private heavyCount;
    private heavyAt;
    private quietSince;
    private loading;
    private poolWasStarted;
    private poolActiveAt;
    private poolDone;
    private layoutMs;
    private frameMs;
    private list;
    private listed;
    private timeMs;
    private predicted;
    private state;
    private mergeMs;
    private presentMs;
    private receiveMs;
    private receivedAt;
    private ownMs;
    private lastShared;
    private aloneScale;
    private aloneMs;
    private slowRun;
    private backedOffAt;
    private eventMs;
    private tiny;
    private giant;
    private shaper;
    constructor(pool: HelperPool, fonts: FontStore);
    /** Records the last frames in `counts.log`. */
    keepLog(): void;
    /**
     * True when `render` should draw this frame. Starts the helpers and gives them the renderer's
     * track without waiting, once the track had a run of heavy frames.
     */
    begin(renderer: CpuRenderer, tileOrder: 4 | 5, timeMs: number): boolean;
    private beginClaimed;
    private giantFrame;
    private tinyFrame;
    private learnAlone;
    /** @frameLoop */
    private learnEventMs;
    /** Takes the time of a frame the renderer drew alone. */
    measured(renderMs: number): void;
    private learn;
    /** @frameLoop */
    private noteHeavy;
    private addHeavy;
    private watchPool;
    private unload;
    private forgetHeavy;
    /** Takes the time the frame's plan took to present. */
    presented(ms: number): void;
    /** @frameLoop */
    private note;
    private loaded;
    private openIfHeavy;
    private fitList;
    private listEvents;
    private feed;
    private prepare;
    /** The frame, with the events that need drawing shared between the renderer and the helpers. */
    render(renderer: CpuRenderer, timeMs: number): Promise<FramePlan>;
    private renderClaimed;
    private endShared;
    private finishUnwoken;
    private renderAlone;
    private finishShared;
    /** @frameLoop */
    private checkPays;
    /** @frameLoop */
    private spent;
    /** @frameLoop */
    private addToParty;
    /** Tells the helpers that still hold this renderer's track to drop it. */
    release(renderer: CpuRenderer): void;
    private drop;
    /** Gives helpers the app's shaper, now and with every later track. */
    setShaper(module: string | null, options: object | undefined): void;
    /** The predicted costs of the frames of the track that was last asked about, when it is done. */
    get costPass(): CostPass | null;
    private keepsHelpers;
    /**
     * Work for when the worker has nothing to draw: predicts the cost of the track's frames in steps
     * of `costSliceMs`, then, if some frame may be heavy and either one has taken over `OBSERVE_MS`
     * or the track animates complex outlines, loads
     * the helpers and warms each with the costliest frame predicted. True while a call right away has
     * more to do. Isolated pages have their helpers from the start, so they do none of it.
     */
    idleStep(renderer: CpuRenderer, tileOrder: 4 | 5): boolean;
    private warmHelpers;
    private load;
    private sendShaper;
    /** @frameLoop */
    private drawEvents;
    private makeArena;
    /** @frameLoop */
    private publishUnits;
    /** @frameLoop */
    private wakeIfLong;
    /** @frameLoop */
    private wake;
    /** @frameLoop */
    private nextOwn;
    private claimsFor;
    private endClaims;
    /** @frameLoop */
    private see;
    private verifyUnits;
    private placeShared;
    /** @frameLoop */
    private receiveClaimed;
    /** @frameLoop */
    private receive;
    private ask;
    private askClaimed;
}
