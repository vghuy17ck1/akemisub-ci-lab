// The layout worker's side of the helpers that draw events: decides when to use them, gives each
// its events, fonts and settings, and hands the results to the renderer's frame.
import { trackHeader } from '../ass/slot-track.js';
import { FontFeed, SharedFaceFiles } from '../fonts/font-mirror.js';
import { FrameJobs } from '../raster/pool-jobs.js';
import { RemoteMasks } from '../render/remote-masks.js';
import { ClaimBlock, Claimer } from './claim-block.js';
import { CostPass } from './cost-pass.js';
import { EventGate } from './event-gate.js';
import { EventShares } from './event-shares.js';
import { HelperSlots } from './helper-slots.js';
import { SharedEventArena, sharedEventsAvailable } from './shared-events.js';
export const LOG_FRAMES = 512;
const LOG_FIELDS = 5;
const FRAME_SHARED = 0;
// the track has not asked for helpers, or they are loading with the gate closed
const FRAME_CLOSED_NOT_LOADED = 1;
// the gate is closed and the frame was predicted under the early threshold
const FRAME_CLOSED_PREDICTED_LIGHT = 2;
// the gate is open and the helpers are still loading
const FRAME_LOADING = 3;
// the gate is open and there was nothing worth sharing
const FRAME_NOT_SPLIT = 4;
// many events that cost too little each, so the helpers are not considered
const FRAME_TINY = 5;
class Helper {
    /** The track it has or is loading. */
    renderer = null;
    feed;
    slots = new HelperSlots(0);
    // the arena it has, by `SharedEventBuffers.id`
    arenaId = 0;
    // the claim block it has, by `ClaimBuffers.id`
    claimId = 0;
    configVersion = 0;
    ready = false;
    /** A helper that failed is not used again. */
    failed = false;
    // it drew its warm frame, or has no need to
    warmed = false;
    // its warm draw has not come back
    warming = false;
    // its events of the frame being made are `events[0, count)`
    events = new Int32Array(64);
    count = 0;
    constructor(feed) {
        this.feed = feed;
    }
}
export class EventDispatcher {
    // a frame predicted this far over the budget opens the gate at once
    static EARLY = 2;
    // helpers load after `RUN` frames this far over the budget, within `WINDOW_MS` of media time
    static HEAVY = 1.5;
    // idle loading waits for a frame that took longer than this
    static OBSERVE_MS = 12;
    static RUN = 8;
    static WINDOW_MS = 10_000;
    // media time that moves further than this between two frames is a seek
    static SEEK_MS = 1_000;
    // helpers drop their track after this much media time without a heavy frame
    static QUIET_MS = 30_000;
    // a frame predicted over this is not drawn to warm the helpers
    static WARM_CAP_MS = 150;
    // sharing stops for `BACKOFF_MS` of media time after `SLOW_RUN` shared frames in a row that took
    // this much of the time predicted for one thread
    static PAYS = 0.85;
    static SLOW_RUN = 8;
    static BACKOFF_MS = 10_000;
    // a frame this close to the budget is left alone, as waking costs memory
    static WAKE_BUDGETS = 1.5;
    // a frame of measured costs under this is drawn without units
    static LIGHT_MS = 1;
    // a frame of this many events, each under `tinyEventMs` of one thread, is drawn alone: listing,
    // sending and merging them costs more than the helpers save
    static MANY_EVENTS = 256;
    // A frame with an event of this much new text (a drawing of hundreds of KB takes 10 ms or more to
    // parse and fill), whose predicted time is `giantBudgets` budgets or more, is shared as soon as
    // the helpers have loaded. Drawn alone it would take 100 ms or more.
    static GIANT_EVENT_CHARS = 50_000;
    counts = {
        frames: 0,
        sharedFrames: 0,
        loads: 0,
        unloads: 0,
        earlyOpens: 0,
        giantLoads: 0,
        backoffs: 0,
        warms: 0,
        sentEvents: 0,
        resets: 0,
        sharedMs: 0,
        partyMs: [0],
        partyEvents: [0],
        layoutOtherMs: 0,
        logged: 0,
    };
    /** Events that helpers drew since creation. */
    drawnEvents = 0;
    /** Events the frame's renderer drew while helpers drew others. */
    ownEvents = 0;
    gate = new EventGate();
    /** The time a frame may take before its events are shared with helpers. */
    setBudget(ms) {
        this.gate.budgetMs = ms;
    }
    /** The events a helper can hold. Read when it gets a track. */
    slotCapacity = 16_384;
    /** Events go to helpers in shared memory: set on isolated pages. Read when a helper gets a track. */
    sharedEvents = sharedEventsAvailable();
    /** The bytes of event text the arena holds. Read when it is made. */
    arenaBytes = SharedEventArena.DEFAULT_BYTES;
    tinyEventMs = 0.02;
    /** Loads and warms helpers when idle for a track that may have heavy frames, once a frame was slow. Tests of other rules turn it off. */
    idleLoad = true;
    /** The time one idle step of the cost pass works. */
    costSliceMs = 3;
    /** Called when idle work can go on, after helpers have loaded. */
    onIdleWork = null;
    giantBudgets = 8;
    wakeMs = 1; // time a frame of an isolated page runs before it may wake the helpers
    pool;
    fonts;
    sharedFaces = null;
    // the events of `arenaFor` in shared memory, when `sharedEvents` is set
    arena = null;
    arenaFor = null;
    arenaResets = 0;
    // Frames on an isolated page are shared by claims: the units of a frame in a block that every
    // party claims from. `claimTest` is for tests: 'layout-nothing' leaves all units to the helpers,
    // 'steal-first' makes the layout worker take from the others before its own queue,
    // 'nothing-after-wake' makes it stop claiming once it has woken the helpers.
    claimTest;
    /** Throws when a frame's units were not drawn exactly once. For tests. */
    verifyClaims = false;
    claimBlock = null;
    claimer = null;
    claiming = false;
    frameId = 0;
    claimPart = {
        events: new Int32Array(0),
        count: 0,
        slots: new Int32Array(0),
        languages: new Uint8Array(0),
    };
    // the units the layout worker claimed in the frame, and how many a retry has gone over
    ownUnits = new Int32Array(64);
    ownCount = 0;
    replayAt = 0;
    // the frame whose helpers `nextOwn` may still wake
    wakeRenderer = null;
    wakeTime = 0;
    wakeStart = 0;
    // the last frame was long, so the next one wakes the helpers as it is published
    wakeNext = false;
    // when the first unit was claimed, and the predicted microseconds of all units and of those drawn
    drawStart = 0;
    unitsMicros = 0;
    drawnMicros = 0;
    // by script event: its position in the frame's list, plus 1, for events in a unit
    unitPosition = new Int32Array(0);
    // the units of the frame that replies drew, for `verifyClaims`
    seen = new Uint8Array(0);
    replyFailed = false;
    masks = new RemoteMasks();
    helpers = [];
    ready = [];
    // the helpers asked for the frame being made are `asked[0, askedCount)`
    asked = [];
    askedCount = 0;
    replies = [];
    drawn = new Map();
    // the events helpers have for the frame being made
    claimed = new Set();
    source = {
        /** @frameLoop */
        claims: (ev) => this.claimed.has(ev),
        /** @frameLoop */
        take: (ev) => this.drawn.get(ev) ?? null,
        /** @frameLoop */
        spent: (ev, ms) => this.spent(ev, ms),
    };
    claimSource = {
        /** @frameLoop */
        claims: () => false,
        /** @frameLoop */
        take: (ev) => this.drawn.get(ev) ?? null,
        /** @frameLoop */
        spent: (ev, ms) => this.spent(ev, ms),
        begin: () => {
            this.replayAt = 0;
        },
        /** @frameLoop */
        inUnit: (ev) => this.unitPosition[ev] !== 0,
        /** @frameLoop */
        nextOwn: (out) => this.nextOwn(out),
    };
    current = null;
    shares = null;
    // the predicted frame costs of the track being made ready, see `idleStep`
    pass = null;
    // the frame being made is the first after a seek
    seekFrame = false;
    // this track had a run of heavy frames, so it gets helpers
    wanted = false;
    // a frame of this track took longer than `OBSERVE_MS`
    observed = false;
    // media times of the last heavy frames that could be split
    heavy = new Float64Array(EventDispatcher.RUN);
    heavyCount = 0;
    // media time of the last heavy frame, split or not
    heavyAt = -Infinity;
    // media time from which no frame was heavy
    quietSince = 0;
    // tracks sent to helpers that have not answered
    loading = 0;
    poolWasStarted = false;
    poolActiveAt = 0;
    poolDone = 0;
    layoutMs = 0;
    frameMs = 0;
    list = new Int32Array(64);
    // events of the frame in `list`, when `measured` is to take its time
    listed = 0;
    // of the frame being made, for the log
    timeMs = 0;
    predicted = -1;
    state = FRAME_SHARED;
    // the frame's renderer's work after its own events, in the last shared frames
    mergeMs = 0;
    presentMs = 0;
    receiveMs = 0;
    receivedAt = 0;
    // the time of the renderer's own events in the shared frame
    ownMs = 0;
    lastShared = false;
    // how long frames drawn alone took, against what was predicted for them
    aloneScale = 1;
    // the time predicted for one thread, of the shared frame being made
    aloneMs = 0;
    slowRun = 0;
    // media time at which sharing stopped
    backedOffAt = -Infinity;
    // time per event of the last frames of many events, 0 for none
    eventMs = 0;
    tiny = false;
    // the frame being made has a giant event
    giant = false;
    shaper = null;
    constructor(pool, fonts) {
        this.pool = pool;
        this.fonts = fonts;
    }
    /** Records the last frames in `counts.log`. */
    keepLog() {
        this.counts.log = new Float64Array(LOG_FRAMES * LOG_FIELDS);
    }
    /**
     * True when `render` should draw this frame. Starts the helpers and gives them the renderer's
     * track without waiting, once the track had a run of heavy frames.
     */
    begin(renderer, tileOrder, timeMs) {
        this.seekFrame = false;
        if (renderer !== this.current) {
            this.current = renderer;
            this.wakeNext = false;
            this.shares = new EventShares(renderer.track, renderer.config().height);
            this.gate.reset();
            this.wanted = false;
            this.observed = false;
            this.forgetHeavy();
            this.quietSince = timeMs;
            this.aloneScale = 1;
            this.slowRun = 0;
            this.backedOffAt = -Infinity;
            this.eventMs = 0;
        }
        else if (timeMs < this.timeMs || timeMs - this.timeMs > EventDispatcher.SEEK_MS) {
            this.forgetHeavy();
            this.quietSince = timeMs;
            this.seekFrame = true;
        }
        this.watchPool(timeMs);
        // idle helpers of an isolated page take no CPU, so they are kept; a track that may have heavy
        // frames keeps its warm ones
        if (!this.sharedEvents &&
            !this.keepsHelpers(renderer) &&
            timeMs - this.quietSince >= EventDispatcher.QUIET_MS) {
            this.unload();
        }
        this.counts.frames++;
        this.listed = 0;
        this.timeMs = timeMs;
        this.predicted = -1;
        this.lastShared = false;
        this.tiny = this.tinyFrame(renderer, timeMs);
        if (this.tiny) {
            this.state = FRAME_TINY;
            renderer.poolPaused = this.loading > 0;
            return false;
        }
        this.giant = false;
        if (this.sharedEvents)
            return this.beginClaimed(renderer, tileOrder, timeMs);
        if (!this.wanted && this.giantFrame(renderer, timeMs)) {
            this.wanted = true;
            this.giant = true;
            this.quietSince = timeMs;
            this.counts.loads++;
            this.counts.giantLoads++;
        }
        if (!this.wanted) {
            this.state = FRAME_CLOSED_NOT_LOADED;
            // listed before it is drawn, to see in `measured` whether the frame could be split
            if (timeMs - this.heavyAt < EventDispatcher.WINDOW_MS) {
                this.listed = this.listEvents(renderer, timeMs, false);
                if (this.counts.log) {
                    this.predicted = this.shares.predict(this.list, this.listed);
                }
            }
        }
        else if (!this.gate.open) {
            // only with helpers that have the track, so one guess that is too high costs no frame time
            if (this.loaded(renderer)) {
                this.state = FRAME_CLOSED_PREDICTED_LIGHT;
                this.openIfHeavy(renderer, timeMs);
            }
            else {
                this.state = FRAME_CLOSED_NOT_LOADED;
                this.prepare(renderer, tileOrder);
            }
        }
        const open = this.wanted && this.gate.open;
        const ready = open && this.prepare(renderer, tileOrder);
        if (open && !ready)
            this.state = FRAME_LOADING;
        // a worker that loads a track would hold up the mask jobs sent to it
        renderer.poolPaused = this.loading > 0;
        return ready;
    }
    // isolated pages have helpers from the start of a track, and each frame decides for itself
    beginClaimed(renderer, tileOrder, timeMs) {
        if (!this.wanted) {
            this.wanted = true;
            this.counts.loads++;
        }
        this.giant = !this.loaded(renderer) && this.giantFrame(renderer, timeMs);
        const ready = this.prepare(renderer, tileOrder);
        if (!ready) {
            this.state = FRAME_LOADING;
            if (this.giant)
                this.counts.giantLoads++;
        }
        else
            this.giant = false;
        renderer.poolPaused = this.loading > 0;
        return ready;
    }
    // True for a frame with a very long new event that would take over `giantBudgets` budgets on one
    // thread and has events to share. Looks at nothing else, so light frames pay a short scan.
    giantFrame(renderer, timeMs) {
        const budgetMs = this.gate.budgetMs;
        if (budgetMs <= 0)
            return false;
        const count = this.listEvents(renderer, timeMs, false);
        const shares = this.shares;
        if (count < 2 || shares.longestUnseen(this.list, count) < EventDispatcher.GIANT_EVENT_CHARS) {
            return false;
        }
        if (shares.predict(this.list, count) < budgetMs * this.giantBudgets)
            return false;
        return shares.splittable(this.list, count, budgetMs);
    }
    // A budget of 0 shares whatever it can.
    tinyFrame(renderer, timeMs) {
        if (this.gate.budgetMs <= 0 || this.eventMs === 0 || this.eventMs >= this.tinyEventMs) {
            return false;
        }
        // the last frame's count saves a listing on frames that are far from tiny
        if (renderer.stats.last.activeEvents < EventDispatcher.MANY_EVENTS)
            return false;
        this.fitList(renderer);
        return renderer.track.queryActiveEvents(timeMs, this.list) >= EventDispatcher.MANY_EVENTS;
    }
    learnAlone(renderMs) {
        const { activeEvents, replayedEvents } = this.current.stats.last;
        this.learnEventMs(renderMs, activeEvents - replayedEvents);
    }
    /** @frameLoop */
    learnEventMs(drawMs, drawn) {
        if (drawn < EventDispatcher.MANY_EVENTS)
            return;
        const ms = drawMs / drawn;
        this.eventMs = this.eventMs === 0 ? ms : 0.75 * this.eventMs + 0.25 * ms;
    }
    /** Takes the time of a frame the renderer drew alone. */
    measured(renderMs) {
        this.wakeNext = false;
        this.learnAlone(renderMs);
        if (this.tiny) {
            // replayed events hide their cost from the learned time, so a slow frame ends the run
            const events = this.current.stats.last.activeEvents;
            if (renderMs > events * this.tinyEventMs)
                this.eventMs = 0;
            this.note(renderMs, this.state, 0);
            return;
        }
        if (this.listed > 0)
            this.learn(this.listed, renderMs);
        if (this.noteHeavy(renderMs) && !this.wanted && !this.sharedEvents)
            this.addHeavy();
        this.gate.add(renderMs);
        this.note(renderMs, this.state, 0);
    }
    // Takes the time of a frame that drew `list[0, count)` on one thread.
    learn(count, ms) {
        const shares = this.shares;
        // light frames say little about the heavy ones that get shared
        if (ms > this.gate.budgetMs) {
            const ratio = Math.min(4, Math.max(0.25, ms / shares.predict(this.list, count)));
            this.aloneScale = 0.75 * this.aloneScale + 0.25 * ratio;
        }
        shares.spread(this.list, count, ms);
    }
    /** @frameLoop */
    noteHeavy(workMs) {
        if (workMs > EventDispatcher.OBSERVE_MS && !this.sharedEvents)
            this.observed = true;
        if (workMs <= this.gate.budgetMs * EventDispatcher.HEAVY)
            return false;
        this.quietSince = this.timeMs;
        return true;
    }
    addHeavy() {
        this.heavyAt = this.timeMs;
        const shares = this.shares;
        if (this.listed === 0 || !shares.splittable(this.list, this.listed, this.gate.budgetMs))
            return;
        const { heavy } = this;
        heavy[this.heavyCount++ % heavy.length] = this.timeMs;
        // the next slot to be written holds the oldest time
        const oldest = heavy[this.heavyCount % heavy.length];
        if (this.heavyCount >= heavy.length && this.timeMs - oldest < EventDispatcher.WINDOW_MS) {
            this.wanted = true;
            this.counts.loads++;
        }
    }
    // The time of the last mask job that came back, to know when the pool has been quiet.
    watchPool(timeMs) {
        const started = this.pool.started;
        if (started && !this.poolWasStarted)
            this.poolActiveAt = timeMs;
        this.poolWasStarted = started;
        const done = this.pool.completed ?? 0;
        if (done !== this.poolDone) {
            this.poolDone = done;
            this.poolActiveAt = timeMs;
        }
    }
    // What the helpers hold for drawing events goes, and the workers with it once no job came back
    // for as long.
    unload() {
        const stopPool = this.loading === 0 &&
            this.pool.started &&
            this.pool.stop !== undefined &&
            this.timeMs - this.poolActiveAt >= EventDispatcher.QUIET_MS;
        if (!stopPool && !this.helpers.some((helper) => helper.renderer !== null))
            return;
        for (let k = 0; k < this.helpers.length; k++) {
            const helper = this.helpers[k];
            if (stopPool) {
                helper.renderer = null;
                helper.ready = false;
                helper.feed = this.feed();
            }
            else if (helper.renderer !== null)
                this.drop(k, helper);
        }
        if (stopPool) {
            this.pool.stop?.();
            this.poolWasStarted = false;
        }
        this.masks = new RemoteMasks();
        // these hold masks that came from the helpers
        this.replies.length = 0;
        this.current?.forgetKeptImages();
        this.wanted = false;
        this.observed = false;
        this.forgetHeavy();
        this.gate.reset();
        this.counts.unloads++;
    }
    forgetHeavy() {
        this.heavyCount = 0;
        this.heavyAt = -Infinity;
    }
    /** Takes the time the frame's plan took to present. */
    presented(ms) {
        if (!this.lastShared)
            return;
        this.presentMs = this.presentMs === 0 ? ms : 0.75 * this.presentMs + 0.25 * ms;
        this.counts.layoutOtherMs += ms;
    }
    /** @frameLoop */
    note(ms, state, helpers) {
        const log = this.counts.log;
        if (!log)
            return;
        const at = (this.counts.logged++ % LOG_FRAMES) * LOG_FIELDS;
        log[at] = this.timeMs;
        log[at + 1] = ms;
        log[at + 2] = this.predicted;
        log[at + 3] = state;
        log[at + 4] = helpers;
    }
    loaded(renderer) {
        for (let k = 0; k < this.helpers.length; k++) {
            const helper = this.helpers[k];
            if (helper.renderer === renderer && helper.ready && !helper.failed)
                return true;
        }
        return false;
    }
    openIfHeavy(renderer, timeMs) {
        const count = this.listEvents(renderer, timeMs, false);
        const shares = this.shares;
        shares.atLeastGuess = this.seekFrame && this.keepsHelpers(renderer);
        const predicted = shares.predict(this.list, count);
        shares.atLeastGuess = false;
        this.predicted = predicted;
        if (predicted > this.gate.budgetMs * EventDispatcher.EARLY) {
            this.gate.openNow();
            this.counts.earlyOpens++;
        }
        else
            this.listed = count;
    }
    fitList(renderer) {
        if (this.list.length < renderer.track.events.count) {
            this.list = new Int32Array(renderer.track.events.count);
        }
    }
    // The font lookups of the events are only needed by a frame that is shared, and a frame drawn
    // alone does them again when it lays the events out.
    listEvents(renderer, timeMs, resolveFonts) {
        this.fitList(renderer);
        return renderer.eventsToDraw(timeMs, this.list, resolveFonts);
    }
    // A feed of fonts for a helper. On isolated pages the files are shared by all helpers.
    feed() {
        if (!this.sharedEvents)
            return new FontFeed(this.fonts);
        this.sharedFaces ??= new SharedFaceFiles();
        return new FontFeed(this.fonts, this.sharedFaces);
    }
    prepare(renderer, tileOrder) {
        if (!this.pool.started) {
            this.pool.start();
            if (!this.pool.started)
                return false;
        }
        this.ready.length = 0;
        for (let k = 0; k < this.pool.size; k++) {
            let helper = this.helpers[k];
            if (!helper) {
                helper = new Helper(this.feed());
                this.helpers[k] = helper;
                this.counts.partyMs.push(0);
                this.counts.partyEvents.push(0);
            }
            if (helper.failed)
                continue;
            if (helper.renderer !== renderer)
                this.load(k, helper, renderer, tileOrder);
            // a helper that is drawing its warm frame would make this frame wait for it
            else if (helper.ready && !helper.warming)
                this.ready.push(k);
        }
        return this.ready.length > 0;
    }
    /** The frame, with the events that need drawing shared between the renderer and the helpers. */
    async render(renderer, timeMs) {
        const shares = this.shares;
        const start = performance.now();
        const count = this.listEvents(renderer, timeMs, true);
        shares.atLeastGuess = this.seekFrame && this.keepsHelpers(renderer);
        this.predicted = shares.predict(this.list, count);
        this.aloneMs = this.predicted * this.aloneScale;
        this.layoutMs = performance.now() - start;
        if (this.claimsFor(renderer))
            return this.renderClaimed(renderer, timeMs, count, start);
        const sinceBackOff = timeMs - this.backedOffAt;
        const split = count > 0 &&
            !(sinceBackOff >= 0 && sinceBackOff < EventDispatcher.BACKOFF_MS) &&
            shares.assign(this.list, count, this.ready.length + 1, this.layoutMs + this.mergeMs + this.presentMs, this.gate.budgetMs);
        shares.atLeastGuess = false;
        if (!split)
            return this.renderAlone(renderer, timeMs, count);
        this.listed = count;
        this.frameMs = this.layoutMs;
        this.receiveMs = 0;
        this.receivedAt = start;
        const helped = this.drawEvents(renderer, timeMs, count);
        renderer.eventSource = this.source;
        try {
            return await renderer.renderShared(timeMs, () => helped);
        }
        finally {
            this.endShared(renderer);
            this.checkPays(performance.now() - start);
            this.finishShared(start);
        }
    }
    // Publishes the units. The helpers are woken at once after a long frame, else when `nextOwn`
    // finds this one long.
    async renderClaimed(renderer, timeMs, count, start) {
        const shares = this.shares;
        const { budgetMs } = this.gate;
        // a guessed cost may be far off, so it does not decide
        const measured = shares.measuredOnly(this.list, count);
        const light = count < 2 || (measured && this.aloneMs < EventDispatcher.LIGHT_MS);
        const heavy = measured && this.aloneMs > budgetMs;
        // a budget of 0 shares whatever it can
        if (count === 0 || (budgetMs > 0 && light))
            return this.renderAlone(renderer, timeMs, count);
        const split = shares.assign(this.list, count, this.ready.length + 1, this.layoutMs + this.mergeMs + this.presentMs, heavy ? budgetMs : 0, budgetMs > 0 ? Math.min(budgetMs, EventShares.UNIT_SPLIT_MS) : budgetMs);
        if (!split)
            return this.renderAlone(renderer, timeMs, count);
        this.listed = count;
        this.frameMs = this.layoutMs;
        this.receiveMs = 0;
        this.receivedAt = start;
        this.claiming = true;
        const limit = this.publishUnits(renderer, count);
        this.askedCount = 0;
        this.wakeRenderer = renderer;
        this.wakeTime = timeMs;
        this.wakeStart = start;
        const block = this.claimBlock;
        this.unitsMicros = 0;
        for (let u = 0; u < block.unitCount; u++)
            this.unitsMicros += block.unitMicros(u);
        if (this.wakeNext || this.claimTest === 'layout-nothing' || this.claimTest === 'steal-first') {
            this.wake(block.unitCount);
        }
        this.wakeNext = false;
        let received;
        // asked only when the renderer has drawn its units, which may wake more helpers
        const claimed = () => {
            received ??= this.receiveClaimed(limit);
            return received;
        };
        renderer.eventSource = this.claimSource;
        try {
            return await renderer.renderShared(timeMs, claimed);
        }
        finally {
            await claimed();
            this.wakeRenderer = null;
            this.endShared(renderer);
            if (this.askedCount > 0)
                this.finishShared(start);
            else
                this.finishUnwoken(start);
        }
    }
    endShared(renderer) {
        renderer.eventSource = null;
        this.endClaims();
        this.claimed.clear();
        this.drawn.clear();
        this.masks.endFrame();
    }
    finishUnwoken(start) {
        const ms = performance.now() - start;
        this.ownMs = 0;
        this.learnEventMs(this.frameMs - this.layoutMs, this.listed);
        this.noteHeavy(this.frameMs);
        this.gate.add(this.frameMs);
        this.note(ms, FRAME_NOT_SPLIT, 0);
    }
    // With the gate open, but drawn as without helpers.
    async renderAlone(renderer, timeMs, count) {
        this.wakeNext = false;
        const plan = await renderer.render(timeMs);
        const ms = renderer.stats.last.renderMs;
        this.learnAlone(ms);
        if (count > 0)
            this.learn(count, ms);
        this.noteHeavy(ms);
        this.gate.add(ms);
        this.note(ms, FRAME_NOT_SPLIT, 0);
        return plan;
    }
    finishShared(start) {
        const end = performance.now();
        const merge = this.receiveMs + end - this.receivedAt;
        this.mergeMs = this.mergeMs === 0 ? merge : 0.75 * this.mergeMs + 0.25 * merge;
        this.lastShared = true;
        // what the events took to draw, wherever they were drawn
        this.learnEventMs(this.frameMs - this.layoutMs, this.listed);
        this.noteHeavy(this.frameMs);
        this.gate.add(this.frameMs);
        // the renderer's own events were counted as it drew them
        this.shares?.measured(0, this.ownMs);
        this.ownMs = 0;
        this.counts.sharedFrames++;
        this.counts.sharedMs += end - start;
        this.counts.layoutOtherMs += this.layoutMs + merge;
        this.note(end - start, FRAME_SHARED, this.askedCount);
    }
    // A budget of 0 shares whatever it can.
    /** @frameLoop */
    checkPays(wallMs) {
        const slow = this.gate.budgetMs > 0 && wallMs >= this.aloneMs * EventDispatcher.PAYS;
        this.slowRun = slow ? this.slowRun + 1 : 0;
        if (this.slowRun < EventDispatcher.SLOW_RUN)
            return;
        this.slowRun = 0;
        this.backedOffAt = this.timeMs;
        this.counts.backoffs++;
    }
    /** @frameLoop */
    spent(ev, ms) {
        this.shares?.record(ev, ms);
        this.frameMs += ms;
        this.ownEvents++;
        this.ownMs += ms;
        this.addToParty(0, ms);
    }
    /** @frameLoop */
    addToParty(party, ms) {
        const { partyMs, partyEvents } = this.counts;
        partyMs[party] = partyMs[party] + ms;
        partyEvents[party] = partyEvents[party] + 1;
    }
    /** Tells the helpers that still hold this renderer's track to drop it. */
    release(renderer) {
        if (this.pass?.renderer === renderer)
            this.pass = null;
        for (let k = 0; k < this.helpers.length; k++) {
            const helper = this.helpers[k];
            if (helper.renderer === renderer)
                this.drop(k, helper);
        }
    }
    drop(k, helper) {
        helper.renderer = null;
        helper.ready = false;
        helper.feed = this.feed();
        if (helper.failed)
            return;
        this.pool.request(k, { type: 'unload', id: FrameJobs.nextJobId() }, []).catch(() => {
            helper.failed = true;
        });
    }
    /** Gives helpers the app's shaper, now and with every later track. */
    setShaper(module, options) {
        this.shaper = module === null ? null : { module, options };
        for (let k = 0; k < this.helpers.length; k++) {
            const helper = this.helpers[k];
            if (!helper.failed)
                this.sendShaper(k, helper, module, options);
        }
    }
    /** The predicted costs of the frames of the track that was last asked about, when it is done. */
    get costPass() {
        return this.pass;
    }
    // a track with frames that may need helpers keeps them through quiet periods
    keepsHelpers(renderer) {
        const { pass } = this;
        return (this.idleLoad &&
            pass !== null &&
            pass.renderer === renderer &&
            pass.done &&
            !pass.light &&
            (this.observed || pass.animatesComplex));
    }
    /**
     * Work for when the worker has nothing to draw: predicts the cost of the track's frames in steps
     * of `costSliceMs`, then, if some frame may be heavy and either one has taken over `OBSERVE_MS`
     * or the track animates complex outlines, loads
     * the helpers and warms each with the costliest frame predicted. True while a call right away has
     * more to do. Isolated pages have their helpers from the start, so they do none of it.
     */
    idleStep(renderer, tileOrder) {
        if (this.sharedEvents)
            return false;
        let { pass } = this;
        if (pass?.renderer !== renderer) {
            pass = new CostPass(renderer);
            this.pass = pass;
        }
        if (!pass.step(this.costSliceMs, EventDispatcher.WARM_CAP_MS))
            return true;
        if (pass.light || !this.idleLoad || this.current !== renderer)
            return false;
        if (!this.observed && !pass.animatesComplex)
            return false;
        if (!this.wanted) {
            this.wanted = true;
            this.counts.loads++;
        }
        // helpers that load now are not the ones of a giant frame
        this.giant = false;
        this.prepare(renderer, tileOrder);
        this.warmHelpers(renderer, pass);
        return false;
    }
    // Each helper that has the track draws the costliest frame once, so its caches and compiled code
    // are warm for the first heavy frame. What it sends back is kept like any drawn event.
    warmHelpers(renderer, pass) {
        if (pass.warmMs < 0)
            return;
        let waiting = 0;
        for (let k = 0; k < this.helpers.length; k++) {
            const helper = this.helpers[k];
            if (helper.renderer === renderer && helper.ready && !helper.failed && !helper.warmed)
                waiting++;
        }
        if (waiting === 0)
            return;
        const count = this.listEvents(renderer, pass.warmMs, true);
        for (let k = 0; k < this.helpers.length; k++) {
            const helper = this.helpers[k];
            if (helper.renderer !== renderer || !helper.ready || helper.failed || helper.warmed)
                continue;
            helper.warmed = true;
            if (count === 0)
                continue;
            const own = Math.min(count, helper.slots.capacity);
            if (helper.events.length < own)
                helper.events = new Int32Array(2 * own);
            helper.events.set(this.list.subarray(0, own));
            helper.count = own;
            helper.warming = true;
            this.counts.warms++;
            this.ask(k, renderer, pass.warmMs).then((reply) => {
                helper.warming = false;
                if (helper.renderer !== renderer)
                    return;
                if (reply?.type === 'drawn')
                    this.masks.receive(k, reply.batch);
                else
                    helper.failed = true;
            });
        }
    }
    load(k, helper, renderer, tileOrder) {
        helper.renderer = renderer;
        if (this.sharedEvents && (this.arenaFor !== renderer || !this.arena))
            this.makeArena(renderer);
        // on an isolated page a slot is a place in the arena
        const slots = this.sharedEvents ? this.arena.capacity : this.slotCapacity;
        helper.slots = new HelperSlots(slots);
        helper.ready = false;
        // the helpers of a giant frame are used as they are
        helper.warmed = this.giant;
        helper.warming = false;
        helper.feed = this.feed();
        helper.configVersion = renderer.configVersion;
        const id = FrameJobs.nextJobId();
        const config = renderer.config(this.pool.size + 1);
        this.loading++;
        if (this.shaper)
            this.sendShaper(k, helper, this.shaper.module, this.shaper.options);
        const header = trackHeader(renderer.track, slots);
        let arena;
        if (this.sharedEvents) {
            this.sharedFaces?.prune((uid) => this.fonts.file(uid) !== undefined);
            arena = this.arena;
            helper.arenaId = arena.buffers.id;
        }
        const track = {
            type: 'track',
            id,
            header,
            tileOrder,
            config,
            ...(arena && { arena: arena.buffers }),
            // the helpers of a giant frame load without the warm-up, to be ready sooner
            ...(!this.giant && {
                warmUp: helper.feed.next(renderer.fontEpoch, renderer.usedFontSets),
            }),
        };
        this.pool.request(k, track, []).then((reply) => {
            this.loading--;
            // a newer track may be loading
            if (helper.renderer === renderer) {
                helper.ready = true;
                // the helper kept part of the fonts, so the next update has to carry them all
                if (reply.type === 'done' && reply.fontsLost)
                    helper.feed = this.feed();
                if (!helper.warmed && this.keepsHelpers(renderer))
                    this.onIdleWork?.();
            }
        }, () => {
            this.loading--;
            helper.failed = true;
        });
    }
    sendShaper(k, helper, module, options) {
        const id = FrameJobs.nextJobId();
        this.pool.request(k, { type: 'shaper', id, module, options }, []).catch(() => {
            helper.failed = true;
        });
    }
    // Sends the helpers their shares at once, and resolves when their events are here. Events of a
    // helper that fails, and those it hands back, are drawn by the frame's renderer.
    /** @frameLoop */
    drawEvents(renderer, timeMs, count) {
        const { ready, helpers, asked, replies } = this;
        const shares = this.shares;
        for (let r = 0; r < ready.length; r++) {
            const helper = helpers[ready[r]];
            helper.count = 0;
            // frame-loop-ignore: grows to the most events of a frame
            if (helper.events.length < count)
                helper.events = new Int32Array(2 * count);
        }
        for (let i = 0; i < count; i++) {
            const party = shares.party[i];
            if (party === 0)
                continue;
            const ev = this.list[i];
            const helper = helpers[ready[party - 1]];
            // what does not fit in a helper's slots is drawn here
            if (helper.count === helper.slots.capacity)
                continue;
            helper.events[helper.count++] = ev;
            this.claimed.add(ev);
        }
        this.askedCount = 0;
        for (let r = 0; r < ready.length; r++) {
            const k = ready[r];
            if (helpers[k].count === 0)
                continue;
            asked[this.askedCount] = k;
            // frame-loop-ignore: the message to a helper and its reply
            replies[this.askedCount++] = this.ask(k, renderer, timeMs);
        }
        return this.receive();
    }
    // sized from the track; one that grows later empties the arena when it is full
    makeArena(renderer) {
        const { track } = renderer;
        const slots = Math.min(this.slotCapacity, Math.max(1024, track.events.count));
        const text = SharedEventArena.textBytes(track, this.arenaBytes);
        const bytes = Math.min(this.arenaBytes, text + (text >> 3) + (1 << 16));
        this.arena = new SharedEventArena(slots, bytes);
        this.arenaFor = renderer;
        this.claimBlock = new ClaimBlock(slots);
        this.claimer = new Claimer(this.claimBlock);
        this.arenaResets = 0;
    }
    // returns the number of events published
    /** @frameLoop */
    publishUnits(renderer, count) {
        const { ready } = this;
        const shares = this.shares;
        const arena = this.arena;
        const block = this.claimBlock;
        const claimer = this.claimer;
        const limit = Math.min(count, block.capacity);
        const part = this.claimPart;
        part.events = this.list;
        part.count = limit;
        // frame-loop-ignore: the arena works on parts
        this.placeShared(renderer, arena, [part]);
        const parties = ready.length + 1;
        const frame = ++this.frameId;
        block.begin(frame, parties);
        for (let i = 0; i < limit; i++) {
            block.setEvent(i, part.slots[i], part.languages[i]);
        }
        shares.buildUnits(this.list, limit, block);
        if (this.unitPosition.length < renderer.track.events.count) {
            // frame-loop-ignore: grows with the track
            this.unitPosition = new Int32Array(renderer.track.events.count);
        }
        const unitEvents = shares.unitEvents;
        for (let i = 0; i < limit; i++) {
            if (unitEvents[i] === 1)
                this.unitPosition[this.list[i]] = i + 1;
        }
        if (this.verifyClaims) {
            // frame-loop-ignore: tests only
            if (this.seen.length < limit)
                this.seen = new Uint8Array(2 * limit);
            this.seen.fill(0, 0, limit);
            this.replyFailed = false;
        }
        this.ownCount = 0;
        this.replayAt = 0;
        claimer.stealFirst = this.claimTest === 'steal-first';
        claimer.begin(0, frame);
        return limit;
    }
    /** @frameLoop */
    wakeIfLong(unit) {
        const block = this.claimBlock;
        const now = performance.now();
        // with no helper awake, the units left are those this renderer has not claimed
        const left = block.unitCount - this.ownCount;
        if (this.ownCount === 1) {
            this.drawStart = now;
            this.drawnMicros = 0;
        }
        else if (left > 0 && now - this.wakeStart >= this.wakeMs) {
            const { budgetMs } = this.gate;
            // the ratio to predicted times cancels an error that all predictions share
            const rest = (this.unitsMicros - this.drawnMicros) / this.drawnMicros;
            const projected = now - this.wakeStart + (now - this.drawStart) * rest;
            if (projected > EventDispatcher.WAKE_BUDGETS * budgetMs) {
                this.wakeNext = true;
                if (this.askedCount === 0) {
                    this.wake(Math.min(left, Math.ceil(projected / budgetMs) - 1));
                }
            }
        }
        this.drawnMicros += block.unitMicros(unit);
    }
    // Asks up to `most` ready helpers, one message each, to claim units until none is left.
    /** @frameLoop */
    wake(most) {
        const { ready, asked, replies } = this;
        const renderer = this.wakeRenderer;
        const parties = Math.min(most, ready.length);
        for (let r = 0; r < parties; r++) {
            const k = ready[r];
            asked[r] = k;
            // frame-loop-ignore: the message to a helper and its reply
            replies[r] = this.askClaimed(k, renderer, this.wakeTime, this.frameId, r + 1);
        }
        this.askedCount = parties;
    }
    /** @frameLoop */
    nextOwn(out) {
        if (this.claimTest === 'layout-nothing')
            return -1;
        let u;
        if (this.replayAt < this.ownCount) {
            u = this.ownUnits[this.replayAt++];
        }
        else {
            if (this.claimTest === 'nothing-after-wake' && this.askedCount > 0)
                return -1;
            u = this.claimer.next();
            if (u < 0)
                return -1;
            if (this.ownCount === this.ownUnits.length) {
                // frame-loop-ignore: grows to the most units one frame claims
                const grown = new Int32Array(2 * this.ownCount);
                grown.set(this.ownUnits);
                this.ownUnits = grown;
            }
            this.ownUnits[this.ownCount++] = u;
            this.replayAt = this.ownCount;
            this.wakeIfLong(u);
        }
        const block = this.claimBlock;
        const n = block.eventsOf(u);
        for (let k = 0; k < n; k++)
            out[k] = this.list[block.positionOf(u, k)];
        return n;
    }
    // Frames on an isolated page, with the events of the renderer in the arena, are shared by claims.
    claimsFor(renderer) {
        return this.arena !== null && this.arenaFor === renderer && this.sharedEvents;
    }
    endClaims() {
        if (!this.claiming)
            return;
        this.claiming = false;
        const block = this.claimBlock;
        if (this.verifyClaims)
            this.verifyUnits(block);
        for (let i = 0; i < this.unitPosition.length; i++)
            this.unitPosition[i] = 0;
    }
    /** @frameLoop */
    see(position) {
        this.seen[position] = this.seen[position] + 1;
    }
    // Every unit was claimed, and every event of a unit was drawn once, by the layout worker or in
    // a reply.
    verifyUnits(block) {
        if (this.replyFailed)
            return;
        const block_ = block;
        for (let k = 0; k < this.ownCount; k++) {
            const u = this.ownUnits[k];
            if (block_.claimedBy(u) !== 0)
                throw new Error(`unit ${u} drawn here, claimed elsewhere`);
            for (let i = 0; i < block_.eventsOf(u); i++)
                this.see(block_.positionOf(u, i));
        }
        for (let u = 0; u < block_.unitCount; u++) {
            if (block_.claimedBy(u) < 0)
                throw new Error(`unit ${u} of frame ${this.frameId} not claimed`);
        }
        const unitEvents = this.shares.unitEvents;
        for (let i = 0; i < this.claimPart.count; i++) {
            const times = this.seen[i];
            if (unitEvents[i] === 1 ? times !== 1 : times !== 0) {
                throw new Error(`event at ${i} of frame ${this.frameId} drawn ${times} times`);
            }
        }
    }
    // puts the events in the arena, all in one generation
    placeShared(renderer, arena, parts) {
        const before = arena.size;
        arena.place(renderer, parts);
        const reset = arena.resets - this.arenaResets;
        this.arenaResets = arena.resets;
        this.counts.resets += reset;
        this.counts.sentEvents += reset > 0 ? arena.size : arena.size - before;
    }
    /** @frameLoop */
    async receiveClaimed(limit) {
        const { helpers, asked, replies } = this;
        const list = this.list;
        for (let j = 0; j < this.askedCount; j++) {
            const k = asked[j];
            const helper = helpers[k];
            const reply = await replies[j];
            if (reply?.type !== 'drawn' || !reply.positions) {
                helper.failed = true;
                this.replyFailed = true;
                continue;
            }
            const began = performance.now();
            let drawnMs = 0;
            const events = this.masks.receive(k, reply.batch);
            const positions = reply.positions;
            for (let i = 0; i < positions.length; i++) {
                const position = positions[i];
                // frame-loop-ignore: a failure
                if (position >= limit)
                    throw new Error('a helper drew an event that is not in the frame');
                const event = events[i];
                if (this.verifyClaims)
                    this.see(position);
                if (event.needsMain)
                    continue;
                const ev = list[position];
                event.eventIndex = ev;
                this.drawn.set(ev, event);
                this.shares?.record(ev, event.cost);
                this.frameMs += event.cost;
                this.drawnEvents++;
                this.addToParty(k + 1, event.cost);
                drawnMs += event.cost;
            }
            this.shares?.measured(this.ready.indexOf(k) + 1, drawnMs);
            this.receiveMs += performance.now() - began;
        }
        this.receivedAt = performance.now();
    }
    /** @frameLoop */
    async receive() {
        const { helpers, asked, replies } = this;
        for (let j = 0; j < this.askedCount; j++) {
            const k = asked[j];
            const helper = helpers[k];
            const reply = await replies[j];
            if (reply?.type !== 'drawn') {
                helper.failed = true;
                continue;
            }
            const began = performance.now();
            let drawnMs = 0;
            const events = this.masks.receive(k, reply.batch);
            for (let i = 0; i < helper.count; i++) {
                const event = events[i];
                if (event.needsMain)
                    continue;
                const ev = helper.events[i];
                // the helper knows it by its slot
                event.eventIndex = ev;
                this.drawn.set(ev, event);
                this.shares?.record(ev, event.cost);
                this.frameMs += event.cost;
                this.drawnEvents++;
                this.addToParty(k + 1, event.cost);
                drawnMs += event.cost;
            }
            this.shares?.measured(this.ready.indexOf(k) + 1, drawnMs);
            this.receiveMs += performance.now() - began;
        }
        this.receivedAt = performance.now();
    }
    // The reply to a helper's events, or null when it failed.
    ask(k, renderer, timeMs) {
        const helper = this.helpers[k];
        const request = helper.slots.take(renderer, helper.events, helper.count);
        const { slots, languages, added } = request;
        this.counts.sentEvents += added.slots.length;
        if (request.reset)
            this.counts.resets++;
        const dropped = this.masks.takeDropped(k);
        const changed = helper.configVersion !== renderer.configVersion;
        helper.configVersion = renderer.configVersion;
        const message = {
            type: 'draw',
            id: FrameJobs.nextJobId(),
            timeMs,
            ...request,
            fonts: helper.feed.next(renderer.fontEpoch, renderer.usedFontSets),
            config: changed ? renderer.config(this.pool.size + 1) : undefined,
            dropped,
        };
        const transfer = [slots, languages, added.slots, added.ints, added.times, dropped].map((a) => a.buffer);
        return this.pool.request(k, message, transfer).catch(() => null);
    }
    // The reply of a helper that claims units of the frame, or null when it failed.
    askClaimed(k, renderer, timeMs, frame, party) {
        const helper = this.helpers[k];
        const arena = this.arena;
        const block = this.claimBlock;
        const dropped = this.masks.takeDropped(k);
        const changed = helper.configVersion !== renderer.configVersion;
        helper.configVersion = renderer.configVersion;
        const newArena = helper.arenaId !== arena.buffers.id;
        helper.arenaId = arena.buffers.id;
        const newBlock = helper.claimId !== block.id;
        helper.claimId = block.id;
        const message = {
            type: 'draw-shared',
            id: FrameJobs.nextJobId(),
            timeMs,
            generation: arena.generation,
            arena: newArena ? arena.buffers : undefined,
            claims: { frame, party, block: newBlock ? block.buffers : undefined },
            fonts: helper.feed.next(renderer.fontEpoch, renderer.usedFontSets),
            config: changed ? renderer.config(this.pool.size + 1) : undefined,
            dropped,
        };
        return this.pool.request(k, message, [dropped.buffer]).catch(() => null);
    }
}
