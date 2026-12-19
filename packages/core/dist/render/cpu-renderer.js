// The CPU path for one script: layout, masks, filters, clips and collisions, giving the image
// list libass would return for a frame (ass_render_frame).
import { loadAat, loadShaper, ShaperNotLoadedError, } from '@akemisub/text';
import { parseAss } from '../ass/index.js';
import { fillSlots } from '../ass/slot-track.js';
import { ASS_OVERRIDE_BIT_SELECTIVE_FONT_SCALE, buildOverrideStyles, resolveUserStyle, styleOverrideBits, } from '../ass/tags/style-override.js';
import { tokenizeAssTrack } from '../ass/tags/tokenizer.js';
import { FontNeededError } from '../fonts/font-set.js';
import { FontUseIndex } from '../fonts/index.js';
import { defaultOutlineMax } from '../geometry/outline-cache.js';
import { EventLayoutArena } from '../layout/arena.js';
import { CollisionState } from '../layout/collisions.js';
import { eventLanguages } from '../layout/event-language.js';
import { LayoutContext, layoutEvent, resolveEventFonts } from '../layout/layout-event.js';
import { MoveLayouts } from '../layout/move-layout.js';
import { EventPlacement } from '../layout/placement.js';
import { FrameScaleState } from '../layout/scale.js';
import { BitmapCache } from '../raster/bitmap-cache.js';
import { BUFFER_POOL_BYTES, BufferPool } from '../raster/buffer-pool.js';
import { BUFFER_POOL_RATIO, resolveCacheLimits, splitCacheLimits, } from '../raster/cache-limits.js';
import { CombinedRuns, GlyphRasterContext } from '../raster/combine.js';
import { CompositeCache } from '../raster/composite-cache.js';
import { applyResult, buildJobs, POOL_CHUNK_AREA, POOL_MIN_AREA, POOL_MIN_AREA_KERNELS, POOL_MIN_JOB_POINTS, POOL_START_COMPOSITES, POOL_START_RASTER_MS, waitingArea, } from '../raster/pool-jobs.js';
import { Rasterizer } from '../raster/rasterizer.js';
import { ShaperRouter } from '../shaping/index.js';
import { DrawnEvent } from './drawn-event.js';
import { EventImageBuilder, EventImageInput } from './event-images.js';
import { EventReuse } from './event-reuse.js';
import { FramePlan } from './frame-plan.js';
import { checkBoolean, checkBottomInset, checkFeature, checkFontScale, checkLanguage, checkLinePosition, checkMargins, checkPixelAspect, } from './renderer-settings.js';
import { addToTotal, newRendererStats } from './renderer-stats.js';
const FULLY_TRANSPARENT = 0xff;
/** An event's box and where its images sit in the frame's scratch list. */
class EventSlot extends EventPlacement {
    imageStart = 0;
    imageEnd = 0;
    /** The script event, an index into the track. */
    ev = 0;
    /** True when the event is drawn from its kept images and was not laid out this frame. */
    replay = false;
    /** The event as another renderer drew it, or null. */
    // what the image stage needs, kept until every event of the frame is laid out. Only a frame
    // that looks up its masks first (see `deferRaster`) uses them, so they are made on first use.
    runs = null;
    input = null;
    // drawn by another renderer, taken in stage two
    claimed = false;
    /** An event of a unit that is not claimed yet, or that another renderer claimed. */
    pending = false;
    built = false;
    /** True when the event has nothing to draw, found after its slot was given out. */
    skipped = false;
}
/** Thrown by `renderNow` when the masks of the frame are made by a pool: `render` waits for them. */
export class RasterPendingError extends Error {
    constructor() {
        super('masks are being made by the raster pool');
    }
}
/** Keeps the layout context and caches across frames, like a libass renderer. */
export class CpuRenderer {
    // the step to the next frame when the last one is not known or far back: a frame at 24 fps
    static STEP_MS = 42;
    static MAX_STEP_MS = 100;
    // `prepareEvent` stops once a cache is this full, so it does not push out what frames use
    static PREPARE_FILL = 0.5;
    track;
    raster;
    /** The frame plan of the last `render` call. */
    images = new FramePlan();
    /** @internal Events that other renderers drew for the next frame. */
    eventSource = null;
    /** @internal Set while the pool's workers are busy: masks are then made here. */
    poolPaused = false;
    // set in `renderShared`: stage one draws this renderer's events in full and stops
    sharing = false;
    fusedFrame = false;
    // stage one of the frame built the images of this renderer's own events
    builtOwn = false;
    // the time of the last frame whose images were listed
    finishedAt = Number.NEGATIVE_INFINITY;
    // the images of `renderEvents`
    eventImages = new FramePlan();
    drawnEvents = [];
    eventsDrawn = 0;
    /** @internal Counts up when `config()` changes. */
    configVersion = 0;
    /** @internal Counts up when the font sets are dropped. */
    fontEpoch = 0;
    // events whose font lookups are done, and the arena that does them and `prepareEvent`
    resolved = null;
    resolveArena = null;
    prepareRuns = null;
    preparePlacement = new EventPlacement();
    ctx;
    scale = new FrameScaleState();
    arena;
    active;
    // the active events of the last full render, to keep its plan while they stay the same
    lastActive;
    lastCount = 0;
    planKept = false;
    // from when until when that plan holds
    planTimes = new Float64Array(2);
    builder = new EventImageBuilder();
    reuse;
    moves;
    collisions;
    scratch = new FramePlan();
    slots = [];
    // by script event: the slot of an event in a unit, plus 1, while a frame claims its events
    slotOfEvent;
    // the events of the unit being drawn in `drawClaimed`
    ownEvents;
    // the runs and image input of the event being laid out, when the frame builds each event's images
    // right after its masks
    sharedRuns = new CombinedRuns();
    sharedInput = new EventImageInput();
    tileOrder;
    poolMinArea;
    poolMinJobPoints;
    outlineJobMinPoints;
    poolChunkArea;
    fillKernel;
    blurKernel;
    maskKernel;
    deferRaster;
    fused;
    wantDefer;
    twoStageOnly;
    buffers = new BufferPool();
    lean;
    poisonRecycled;
    recycleBuffers;
    lease;
    gpuFilters;
    pool;
    limits;
    fontScale = 1;
    margins = { top: 0, bottom: 0, left: 0, right: 0 };
    useMargins = false;
    linePosition = 0;
    bottomInset = 0;
    pixelAspect = 0;
    language;
    userStyle = resolveUserStyle({});
    overrideBits = ASS_OVERRIDE_BIT_SELECTIVE_FONT_SCALE;
    counters = newRendererStats();
    // frame start time, in a typed array so the double is not boxed
    clock = new Float64Array(1);
    // Stage one of a frame whose masks the pool is making. `render` finishes it after the wait
    // instead of laying out every event again. Anything that changes the caches or the layout
    // drops it.
    stagedValid = false;
    stagedTimeMs = 0;
    stagedCount = 0;
    stagedSlots = 0;
    stagedReplayed = 0;
    // Jobs sent during layout: the frame they belong to, the job in it and the run
    flightFrames = [];
    flightJobs = [];
    flightRuns = [];
    sentEntries = 0; // waiting composites that are in a job
    scannedEntries = 0; // waiting composites whose pixels are counted in `waitingPixels`
    waitingPixels = 0;
    lastMissArea = Infinity; // glyph pixels the last frame waited for, to guess the next
    lastMissPoints = Infinity; // outline points of the masks the last frame made
    sentPixels = 0;
    // cache counters at the end of the last frame, to get the counts of the next one
    seen = new Int32Array(8);
    getString = (id) => this.ctx.program.getString(id);
    width;
    height;
    storageWidth;
    storageHeight;
    constructor(options) {
        this.track =
            options.track ??
                parseAss(options.script, options.onWarning && { onWarning: options.onWarning });
        this.lean = options.lean === true;
        const program = tokenizeAssTrack(this.track, { lazy: true, sparse: this.lean });
        this.ctx = new LayoutContext(this.track, program, options.fonts, options.shapers ?? new ShaperRouter(() => { }));
        this.width = options.width;
        this.height = options.height;
        this.storageWidth = options.storageWidth;
        this.storageHeight = options.storageHeight;
        this.tileOrder = options.tileOrder ?? 4;
        this.fillKernel = options.fillKernel ?? null;
        this.blurKernel = options.blurKernel ?? null;
        this.maskKernel = options.maskKernel ?? null;
        this.ctx.outlines.drawingKernel = options.drawingKernel ?? null;
        this.ctx.outlines.strokeKernel = options.strokeKernel ?? null;
        this.poolChunkArea = options.poolChunkArea ?? POOL_CHUNK_AREA;
        this.poolMinArea =
            options.poolMinArea ??
                (this.fillKernel || this.blurKernel || this.maskKernel
                    ? POOL_MIN_AREA_KERNELS
                    : POOL_MIN_AREA);
        this.poolMinJobPoints = options.poolMinJobPoints ?? POOL_MIN_JOB_POINTS;
        this.outlineJobMinPoints = options.outlineJobMinPoints;
        this.pool = options.rasterPool ?? null;
        this.wantDefer = options.deferRaster === true;
        this.twoStageOnly = options.twoStage === true;
        this.deferRaster = this.wantDefer || this.pool?.started === true;
        this.fused = !this.deferRaster && !this.twoStageOnly;
        this.poisonRecycled = options.poisonRecycled === true;
        this.recycleBuffers = options.recycleBuffers !== false;
        this.lease = options.maskRegion?.lease() ?? null;
        this.gpuFilters = options.gpuFilters === true;
        this.limits = options.cacheLimits ?? {};
        this.applyOptions(options);
        this.ctx.eventLanguage = eventLanguages(this.track, this.language);
        this.updateScale();
        this.resetRaster();
        this.arena = EventLayoutArena.forProgram(program);
        this.active = new Int32Array(this.track.events.count);
        this.lastActive = new Int32Array(this.track.events.count);
        this.slotOfEvent = new Int32Array(this.track.events.count);
        this.ownEvents = new Int32Array(this.track.events.count);
        this.collisions = new CollisionState(this.track.events.count);
        this.reuse = new EventReuse(program);
        this.moves = new MoveLayouts(program);
        this.applyStyleOverride();
    }
    /** Counters of the last frame and of all frames, and the fill of the caches. */
    get stats() {
        const c = this.counters.caches;
        const { composites, bitmaps } = this.raster;
        const { outlines } = this.ctx;
        c.compositeBytes = composites.totalBytes;
        c.compositeMaxBytes = composites.maxBytes;
        c.bitmapBytes = bitmaps.totalBytes;
        c.bitmapMaxBytes = bitmaps.maxBytes;
        c.outlineEntries = outlines.entries;
        c.outlineMaxEntries = outlines.maxEntries;
        return this.counters;
    }
    /** ass_set_font_scale. Cached masks are dropped. */
    setFontScale(fontScale) {
        if (checkFontScale(fontScale) === this.fontScale)
            return;
        this.fontScale = fontScale;
        this.reconfigure();
    }
    /** ass_set_margins, with its argument order. Cached masks are dropped. */
    setMargins(top, bottom, left, right) {
        const m = checkMargins({ top, bottom, left, right });
        const o = this.margins;
        if (m.top === o.top && m.bottom === o.bottom && m.left === o.left && m.right === o.right)
            return;
        this.margins = m;
        this.reconfigure();
    }
    /** ass_set_use_margins. */
    setUseMargins(useMargins) {
        this.useMargins = checkBoolean('useMargins', useMargins);
        this.updateScale();
        this.invalidateLayout();
    }
    /** ass_set_line_position. Cached masks are dropped. */
    setLinePosition(linePosition) {
        if (checkLinePosition(linePosition) === this.linePosition)
            return;
        this.linePosition = linePosition;
        this.reconfigure();
    }
    /** Moves bottom aligned events that are not positioned up. Cached masks stay. */
    setBottomInset(pixels) {
        if (checkBottomInset(pixels) === this.bottomInset)
            return;
        this.bottomInset = pixels;
        this.updateScale();
        this.invalidateLayout();
    }
    /** ass_set_pixel_aspect. Cached masks are dropped. */
    setPixelAspect(pixelAspect) {
        if (checkPixelAspect(pixelAspect) === this.pixelAspect)
            return;
        this.pixelAspect = pixelAspect;
        this.reconfigure();
    }
    /** ass_set_selective_style_override and ass_set_selective_style_override_enabled. */
    setStyleOverride(style, apply) {
        this.userStyle = resolveUserStyle(style);
        this.overrideBits = styleOverrideBits(apply);
        this.applyStyleOverride();
        this.reconfigure();
    }
    /** The language for CJK fallback, or undefined to use the header and the text. Drops cached fonts. */
    setLanguage(language) {
        this.language = checkLanguage(language);
        this.ctx.eventLanguage = eventLanguages(this.track, this.language);
        this.clearFonts();
        this.invalidateLayout();
    }
    /** ass_track_set_feature. */
    setFeature(feature, enable) {
        checkFeature(feature, enable);
        if (feature === 'bidiBrackets')
            this.ctx.bidiBrackets = enable;
        if (feature === 'wholeTextLayout')
            this.ctx.wholeTextLayout = enable;
        this.invalidateLayout();
    }
    /** Like ass_set_cache_limits. Takes effect when the caches are next cut. */
    setCacheLimits(glyphMax, bitmapMaxMegabytes) {
        const limits = { glyphMax, bitmapMaxMegabytes };
        resolveCacheLimits(limits, defaultOutlineMax());
        this.limits = limits;
        this.applyCacheLimits();
        this.configVersion++;
    }
    /** @internal The face a font description selects when it is loaded. */
    loadedFace(desc) {
        return this.ctx.fonts.loadedFace?.(desc);
    }
    /** @internal With `parties` above 1, the caches are sized for one of that many renderers. */
    config(parties = 1) {
        return {
            width: this.width,
            height: this.height,
            storageWidth: this.storageWidth,
            storageHeight: this.storageHeight,
            fontScale: this.fontScale,
            margins: this.margins,
            useMargins: this.useMargins,
            linePosition: this.linePosition,
            bottomInset: this.bottomInset,
            pixelAspect: this.pixelAspect,
            userStyle: this.userStyle,
            overrideBits: this.overrideBits,
            language: this.language,
            bidiBrackets: this.ctx.bidiBrackets,
            wholeTextLayout: this.ctx.wholeTextLayout,
            cacheLimits: parties > 1 ? splitCacheLimits(this.limits, parties, defaultOutlineMax()) : this.limits,
        };
    }
    /** @internal Takes the settings of another renderer. Caches are dropped. */
    applyConfig(c) {
        this.width = c.width;
        this.height = c.height;
        this.storageWidth = c.storageWidth;
        this.storageHeight = c.storageHeight;
        this.fontScale = c.fontScale;
        this.margins = c.margins;
        this.useMargins = c.useMargins;
        this.linePosition = c.linePosition;
        this.bottomInset = c.bottomInset;
        this.pixelAspect = c.pixelAspect;
        this.userStyle = c.userStyle;
        this.overrideBits = c.overrideBits;
        this.limits = c.cacheLimits;
        this.ctx.bidiBrackets = c.bidiBrackets;
        this.ctx.wholeTextLayout = c.wholeTextLayout;
        if (c.language !== this.language) {
            this.language = c.language;
            this.ctx.eventLanguage = eventLanguages(this.track, this.language);
            this.clearFonts();
        }
        this.applyStyleOverride();
        this.reconfigure();
    }
    /** Changes the frame size, like ass_set_frame_size. Cached masks are dropped. */
    resize(width, height) {
        this.width = width;
        this.height = height;
        this.reconfigure();
    }
    /** Changes the video size that ScaledBorderAndShadow and LayoutRes use. Cached masks are dropped. */
    setStorageSize(width, height) {
        if (width === this.storageWidth && height === this.storageHeight)
            return;
        this.storageWidth = width;
        this.storageHeight = height;
        this.reconfigure();
    }
    /**
     * Switches between CPU filtered masks and masks the device filters. The caches and kept events
     * are dropped, so a frame never mixes the two.
     */
    setGpuFilters(on) {
        if (on === this.gpuFilters)
            return;
        this.gpuFilters = on;
        this.resetRaster();
        this.invalidateLayout();
    }
    /** Call after fonts were added to or removed from the FontManager. Cached faces and masks are dropped. */
    fontsChanged() {
        this.stagedValid = false;
        this.planKept = false;
        this.clearFonts();
        this.resetRaster();
        this.reuse.clear();
        this.moves.clear();
    }
    clearFonts() {
        this.ctx.clearFonts();
        this.resolved?.fill(0);
        this.fontEpoch++;
    }
    /** @internal The fallback language id of an event. */
    languageOf(ev) {
        return this.ctx.eventLanguage[ev];
    }
    /**
     * @internal For a `slotTrack`: puts `added` into their slots, after emptying every slot when
     * `reset`. `languages` holds the language of each slot in `slots`.
     */
    loadSlots(slots, languages, added, reset) {
        if (reset)
            this.dropSlots();
        fillSlots(this.track, added);
        this.readSlots(added.slots, added.slots.length);
        this.setLanguages(slots, languages);
    }
    /** @internal Empties every slot of a `slotTrack`, and what was learned from their events. */
    dropSlots() {
        this.ctx.program.dropEvents();
        // these hold ids of the strings that were dropped
        this.applyStyleOverride();
        this.ctx.fontSets.clear();
        this.moves.reset();
    }
    /** @internal Reads the tags of the events just put in `slots[0, count)`. */
    readSlots(slots, count) {
        const program = this.ctx.program;
        for (let i = 0; i < count; i++)
            program.readEvent(slots[i]);
    }
    /** @internal The fallback language of each of the events in `slots`. */
    setLanguages(slots, languages) {
        for (let i = 0; i < slots.length; i++) {
            this.ctx.eventLanguage[slots[i]] = languages[i];
        }
    }
    /** @internal The font sets used since they were last dropped. */
    get usedFontSets() {
        return this.ctx.fontSets.used;
    }
    /**
     * @internal The events `render(timeMs)` has to draw, written to `out`, after their font lookups
     * unless `resolve` is false. Other renderers may draw them: see `eventSource`.
     */
    eventsToDraw(timeMs, out, resolve = true) {
        const count = this.track.queryActiveEvents(timeMs, this.active);
        if (this.canKeepPlan(count, timeMs))
            return 0;
        let n = 0;
        for (let j = 0; j < count; j++) {
            const ev = this.active[j];
            if (resolve)
                this.resolveFonts(timeMs, ev);
            if (!this.reuse.canReplay(ev, timeMs))
                out[n++] = ev;
        }
        return n;
    }
    // Does the font lookups of an event once, so faces are added and reported in the order one
    // renderer would, whoever draws the event.
    /** @frameLoop */
    resolveFonts(timeMs, ev) {
        // frame-loop-ignore: made on the first use
        this.resolved ??= new Uint8Array(this.track.events.count);
        if (this.resolved[ev])
            return;
        // frame-loop-ignore: made on the first use
        this.resolveArena ??= EventLayoutArena.forProgram(this.ctx.program);
        resolveEventFonts(this.ctx, this.scale, ev, timeMs, this.resolveArena);
        this.resolved[ev] = 1;
    }
    /**
     * @internal Lays out event `ev` at `timeMs` and makes its masks, between frames, so the frame that
     * first shows it finds them in the caches. Leaves the frame state as it was. False when the
     * caches are too full to take more.
     * @frameLoop
     */
    prepareEvent(ev, timeMs) {
        const { ctx, raster } = this;
        const { bitmaps, composites } = raster;
        const fill = CpuRenderer.PREPARE_FILL;
        if (
        // a frame that waits for its masks owns the waiting composites
        this.stagedValid ||
            this.flightRuns.length > 0 ||
            bitmaps.totalBytes > fill * bitmaps.maxBytes ||
            composites.totalBytes > fill * composites.maxBytes ||
            ctx.outlines.entries > fill * ctx.outlines.maxEntries ||
            ctx.shapeCache.fill > fill) {
            return false;
        }
        // frame-loop-ignore: made on the first use
        this.resolveArena ??= EventLayoutArena.forProgram(ctx.program);
        // frame-loop-ignore: made on the first use
        this.prepareRuns ??= new CombinedRuns();
        try {
            if (layoutEvent(ctx, this.scale, ev, timeMs, this.resolveArena, this.preparePlacement)) {
                raster.renderAndCombine(this.resolveArena, this.scale, this.prepareRuns);
            }
        }
        finally {
            raster.resolvePending();
            // the next frame counts only its own cache hits and misses
            this.markSeen();
        }
        return true;
    }
    /** Renders one frame. Shapers load on demand, so the call is async. */
    async render(timeMs) {
        const start = performance.now();
        let retried = false;
        for (;;) {
            try {
                if (this.stagedValid && this.stagedTimeMs === timeMs) {
                    const plan = await this.finishStaged();
                    if (plan)
                        return plan;
                    continue;
                }
                const plan = this.renderNow(timeMs);
                if (retried)
                    this.addEarlierPasses(performance.now() - start);
                return plan;
            }
            catch (e) {
                retried = true;
                // the stage one of this call is kept, the next turn finishes it
                if (e instanceof RasterPendingError)
                    continue;
                await CpuRenderer.loadMissing(e);
            }
        }
    }
    // Loads the shaper a pass lacked, or throws what else stopped it.
    static async loadMissing(error) {
        if (!(error instanceof ShaperNotLoadedError))
            throw error;
        if (error.kind === 'aat')
            await loadAat();
        else
            await loadShaper(error.kind);
    }
    /**
     * @internal Like `render`, drawing the events `eventSource` does not claim while the others are
     * made elsewhere. `claimed` is called once this renderer has drawn its own, and resolves when
     * `eventSource` can give the others.
     */
    async renderShared(timeMs, claimed) {
        this.sharing = true;
        try {
            for (;;) {
                try {
                    // a plan that is kept as it is
                    const plan = this.renderNow(timeMs);
                    await claimed();
                    return plan;
                }
                catch (e) {
                    if (e instanceof RasterPendingError)
                        break;
                    await CpuRenderer.loadMissing(e);
                }
            }
        }
        finally {
            this.sharing = false;
        }
        await claimed();
        return (await this.finishStaged()) ?? this.render(timeMs);
    }
    /**
     * @internal Draws events without their frame: no replay, order or collisions. For a renderer
     * with no raster pool. The result holds until the next call.
     */
    async renderEvents(timeMs, events, append = false) {
        for (;;) {
            try {
                return this.renderEventsNow(timeMs, events, append);
            }
            catch (e) {
                await CpuRenderer.loadMissing(e);
            }
        }
    }
    /** @frameLoop */
    renderEventsNow(timeMs, events, append) {
        const { ctx, scale, arena, raster, sharedRuns, sharedInput } = this;
        const out = this.eventImages;
        const drawn = this.drawnEvents;
        if (!append)
            this.beginEvents();
        const base = this.eventsDrawn;
        for (let n = 0; n < events.length; n++) {
            const i = base + n;
            // frame-loop-ignore: grows to the most events of a call
            if (i === drawn.length)
                drawn.push(new DrawnEvent(out));
            const event = drawn[i];
            event.start = out.count;
            let laid = null;
            event.needsMain = false;
            const began = performance.now();
            try {
                laid = this.moves.layout(ctx, scale, events[n], timeMs, arena, event);
            }
            catch (e) {
                if (!(e instanceof FontNeededError))
                    throw e;
                event.needsMain = true;
            }
            event.drawn = laid !== null;
            if (laid) {
                raster.renderAndCombine(laid, scale, sharedRuns);
                sharedInput.capture(laid, scale);
                this.builder.addEvent(out, sharedRuns, sharedInput, scale, raster, this.getString, event);
            }
            event.end = out.count;
            event.cost = performance.now() - began;
        }
        this.eventsDrawn = base + events.length;
        if (!append)
            this.endEvents();
        return drawn;
    }
    /**
     * @internal The events drawn by the calls of `renderEvents` since the last `beginEvents` or call
     * without `append`. `append` adds to them, and the images of all hold until the next of those.
     */
    get appendedEvents() {
        return this.eventsDrawn;
    }
    /** @internal Starts a run of `renderEvents` calls with `append`. @frameLoop */
    beginEvents() {
        // the images of the last run are gone, so what it evicted can be taken
        this.buffers.releaseHeld();
        this.eventImages.clear();
        this.moves.beginFrame();
        this.eventsDrawn = 0;
    }
    /** @internal Ends a run of `renderEvents` calls with `append`. @frameLoop */
    endEvents() {
        this.moves.endFrame();
        this.raster.bitmaps.cut();
        this.raster.composites.cut();
    }
    // Waits for the pool and builds the images of the kept stage one. Null when something dropped
    // the stage during the wait, and the frame is then made again from the start.
    async finishStaged() {
        await this.makeMasks();
        if (!this.stagedValid)
            return null;
        this.stagedValid = false;
        return this.stageTwo(this.stagedTimeMs, this.stagedCount, this.stagedSlots, this.stagedReplayed);
    }
    // `renderNow` times its last pass only. The time of the passes before it and of the waits for
    // masks and shapers belongs to the frame as well.
    addEarlierPasses(wholeMs) {
        const { last, total } = this.counters;
        const earlier = wholeMs - last.renderMs;
        last.renderMs += earlier;
        total.renderMs += earlier;
    }
    /**
     * Renders one frame without waiting. Throws `ShaperNotLoadedError` when the text needs a shaper
     * that is not loaded yet: load it (see `render`) and call again.
     *
     * @frameLoop
     */
    renderNow(timeMs) {
        this.stagedValid = false;
        // frame-loop-ignore: only a pass that did not finish leaves jobs
        if (this.flightRuns.length > 0)
            this.abandonFlight();
        this.sentEntries = 0;
        this.scannedEntries = 0;
        this.waitingPixels = 0;
        this.sentPixels = 0;
        // while the helpers load, nothing takes the masks of a deferred frame
        const wantDeferNow = this.wantDefer || (this.pool?.started === true && !this.poolPaused);
        if (wantDeferNow !== this.deferRaster)
            this.switchRaster(wantDeferNow);
        const missesAt = this.raster.composites.misses;
        const areaAt = this.raster.composites.missArea;
        const msAt = this.raster.bitmaps.constructMs;
        const pointsAt = this.raster.bitmaps.missPoints;
        this.raster.bitmaps.jobPoints = 0;
        // a frame like the last one, which stayed under the pool limit, fills its glyphs on the spot
        const quiet = this.fillKernel !== null
            ? this.lastMissPoints < this.poolMinJobPoints
            : this.lastMissArea < this.poolMinArea;
        this.raster.bitmaps.deferFill = this.deferRaster && !(this.pool !== null && quiet);
        this.raster.bitmaps.deferOutlines =
            this.raster.bitmaps.deferFill && this.fillKernel !== null && this.pool?.started === true;
        this.clock[0] = performance.now();
        let replayed = 0;
        const { ctx, scale, arena, raster } = this;
        const count = ctx.track.queryActiveEvents(timeMs, this.active);
        if (this.canKeepPlan(count, timeMs)) {
            // cutting the caches can still evict what the events use, and then they are drawn again
            const held = raster.bitmaps.totalBytes + raster.composites.totalBytes;
            raster.bitmaps.cut();
            raster.composites.cut();
            if (raster.bitmaps.totalBytes + raster.composites.totalBytes < held)
                this.planKept = false;
            this.images.timeMs = timeMs;
            this.endFrame(count, count);
            return this.images;
        }
        // Stage one: lay out every event and look up its masks. Stage two builds the images in event
        // order, once the masks of the whole frame exist. When the masks are made on the spot, stage
        // one builds the images of each event right away, which keeps its data in the cache.
        let slotCount = 0;
        const source = this.sharing ? this.eventSource : null;
        const claiming = source?.nextOwn !== undefined;
        if (claiming)
            source?.begin?.();
        const fused = this.fused && !this.sharing;
        this.fusedFrame = fused;
        this.builtOwn = this.sharing;
        if (fused || this.sharing)
            this.scratch.clear();
        this.moves.beginFrame();
        for (let j = 0; j < count; j++) {
            const ev = this.active[j];
            const slot = this.slot(slotCount);
            slot.ev = ev;
            slot.skipped = false;
            slot.pending = false;
            slot.built = false;
            if (fused) {
                const scratch = this.scratch;
                slot.imageStart = scratch.count;
                if (this.reuse.canReplay(ev, timeMs)) {
                    this.reuse.replay(ev, scratch, slot, raster.composites);
                    slot.imageEnd = scratch.count;
                    slotCount++;
                    replayed++;
                    continue;
                }
                const remote = this.eventSource?.claims(ev) ? this.eventSource.take(ev) : null;
                if (remote) {
                    if (!remote.drawn)
                        continue;
                    remote.copyTo(scratch, slot);
                    slot.imageEnd = scratch.count;
                    this.keepRemote(ev, timeMs, remote, slot);
                    slotCount++;
                    continue;
                }
                const laid = this.moves.layout(ctx, scale, ev, timeMs, arena, slot);
                if (!laid)
                    continue;
                const runs = this.sharedRuns;
                const input = this.sharedInput;
                raster.renderAndCombine(laid, scale, runs);
                input.capture(laid, scale);
                const poolBefore = scratch.pool.allocations;
                this.builder.addEvent(scratch, runs, input, scale, raster, this.getString, slot);
                slot.imageEnd = scratch.count;
                const ownMasks = scratch.pool.allocations !== poolBefore;
                this.reuse.store(ev, timeMs, scratch, slot.imageStart, slot.imageEnd, slot, runs, ownMasks);
                slotCount++;
                continue;
            }
            if (this.reuse.canReplay(ev, timeMs)) {
                slot.replay = true;
                slot.claimed = false;
                slotCount++;
                replayed++;
                continue;
            }
            slot.replay = false;
            if (claiming && source?.inUnit?.(ev)) {
                // drawn by whoever claims its unit
                slot.claimed = false;
                slot.pending = true;
                this.slotOfEvent[ev] = slotCount + 1;
                slotCount++;
                continue;
            }
            slot.claimed = this.eventSource?.claims(ev) ?? false;
            if (slot.claimed) {
                slotCount++;
                continue;
            }
            const began = this.sharing ? performance.now() : 0;
            const laid = this.moves.layout(ctx, scale, ev, timeMs, arena, slot);
            if (!laid)
                continue;
            // frame-loop-ignore: a slot makes its runs and input once, the first time a frame defers
            if (!slot.runs)
                slot.runs = new CombinedRuns();
            // frame-loop-ignore: see above
            if (!slot.input)
                slot.input = new EventImageInput();
            const runs = slot.runs;
            const input = slot.input;
            raster.renderAndCombine(laid, scale, runs);
            input.capture(laid, scale);
            slotCount++;
            if (this.sharing) {
                // the pool's workers are drawing events, and the time of this one is measured whole
                raster.resolvePending();
                slot.built = this.buildSlot(slot, timeMs);
                this.eventSource?.spent?.(ev, performance.now() - began);
            }
            else if (this.pool?.started && !this.poolPaused)
                this.sendChunk(false);
        }
        if (claiming && source)
            this.drawClaimed(source, slotCount, timeMs);
        this.moves.endFrame();
        const pool = this.pool;
        if (pool) {
            this.lastMissArea = waitingArea(raster.composites, 0);
            this.lastMissPoints = raster.bitmaps.missPoints - pointsAt;
        }
        if (pool &&
            this.fusedFrame &&
            !pool.started &&
            !this.poolPaused &&
            raster.composites.misses - missesAt >= POOL_START_COMPOSITES &&
            (this.fillKernel !== null
                ? raster.bitmaps.constructMs - msAt >= POOL_START_RASTER_MS
                : raster.composites.missArea - areaAt >= this.poolMinArea)) {
            // frame-loop-ignore: only the frame that starts the pool
            pool.start();
        }
        // frame-loop-ignore: only frames shared with other renderers
        if (this.sharing)
            this.holdStage(timeMs, count, slotCount, replayed);
        const misses = raster.composites.waitingEntries.length;
        if (pool && misses > 0 && !this.poolPaused) {
            // A pool that has not started starts on the first frame with many new masks, and that frame
            // is made here while the workers load.
            // frame-loop-ignore: starts once
            if (!pool.started && misses >= POOL_START_COMPOSITES)
                pool.start();
            // frame-loop-ignore: only frames with new masks wait for the pool
            else if (pool.started && this.sendChunk(true)) {
                // frame-loop-ignore: only frames with new masks wait for the pool
                this.holdStage(timeMs, count, slotCount, replayed);
            }
        }
        return this.stageTwo(timeMs, count, slotCount, replayed);
    }
    // Stage one of a frame whose events are claimed in units: lays out and rasters the units this
    // renderer claims, in the slots of their events, and leaves the others to the renderers that
    // claimed them.
    /** @frameLoop */
    drawClaimed(source, slotCount, timeMs) {
        const { ctx, scale, arena, raster } = this;
        const list = this.ownEvents;
        for (;;) {
            const n = source.nextOwn?.(list) ?? -1;
            if (n < 0)
                break;
            for (let k = 0; k < n; k++) {
                const ev = list[k];
                const slot = this.slots[this.slotOfEvent[ev] - 1];
                slot.pending = false;
                const began = performance.now();
                const laid = this.moves.layout(ctx, scale, ev, timeMs, arena, slot);
                if (!laid) {
                    slot.skipped = true;
                    continue;
                }
                // frame-loop-ignore: a slot makes its runs and input once, the first time a frame defers
                if (!slot.runs)
                    slot.runs = new CombinedRuns();
                // frame-loop-ignore: see above
                if (!slot.input)
                    slot.input = new EventImageInput();
                raster.renderAndCombine(laid, scale, slot.runs);
                slot.input.capture(laid, scale);
                raster.resolvePending();
                slot.built = this.buildSlot(slot, timeMs);
                source.spent?.(ev, performance.now() - began);
            }
        }
        for (let k = 0; k < slotCount; k++) {
            const slot = this.slots[k];
            this.slotOfEvent[slot.ev] = 0;
            if (!slot.pending)
                continue;
            slot.pending = false;
            slot.claimed = true;
        }
    }
    // Keeps stage one for `finishStaged`.
    holdStage(timeMs, count, slotCount, replayed) {
        this.stagedValid = true;
        this.stagedTimeMs = timeMs;
        this.stagedCount = count;
        this.stagedSlots = slotCount;
        this.stagedReplayed = replayed;
        throw new RasterPendingError();
    }
    // Stage two: the masks of the frame exist, so build the images of every event in order.
    /** @frameLoop */
    stageTwo(timeMs, count, slotCount, replayed) {
        const { raster } = this;
        raster.resolvePending();
        // a fused frame built its images in stage one
        let drawn = slotCount;
        if (!this.fusedFrame) {
            if (!this.builtOwn)
                this.scratch.clear();
            drawn = 0;
            for (let k = 0; k < slotCount; k++) {
                const slot = this.slots[k];
                if (!slot.built && !this.buildSlot(slot, timeMs))
                    continue;
                // events with nothing to draw leave no gap
                this.slots[k] = this.slots[drawn];
                this.slots[drawn++] = slot;
            }
        }
        this.finishFrame(drawn, timeMs);
        // the plan of the last frame is gone, so what that frame evicted can be taken
        this.buffers.releaseHeld();
        raster.bitmaps.cut();
        raster.composites.cut();
        this.endFrame(count, replayed);
        for (let j = 0; j < count; j++)
            this.lastActive[j] = this.active[j];
        this.lastCount = count;
        this.planKept = this.findPlanTimes(count, timeMs);
        this.reuse.endFrame();
        return this.images;
    }
    // Appends the images of a slot's event. False when it has nothing to draw.
    /** @frameLoop */
    buildSlot(slot, timeMs) {
        const { scale, raster, scratch } = this;
        if (slot.skipped)
            return false;
        slot.imageStart = scratch.count;
        if (slot.replay) {
            this.reuse.replay(slot.ev, scratch, slot, raster.composites);
            slot.imageEnd = scratch.count;
            return true;
        }
        let runs = slot.runs;
        let input = slot.input;
        if (slot.claimed) {
            const remote = this.eventSource?.take(slot.ev);
            if (remote) {
                if (!remote.drawn)
                    return false;
                remote.copyTo(scratch, slot);
                slot.imageEnd = scratch.count;
                this.keepRemote(slot.ev, timeMs, remote, slot);
                return true;
            }
            // handed back: drawn here from the start
            const laid = this.moves.layout(this.ctx, scale, slot.ev, timeMs, this.arena, slot);
            if (!laid)
                return false;
            runs = this.sharedRuns;
            input = this.sharedInput;
            raster.renderAndCombine(laid, scale, runs);
            input.capture(laid, scale);
            raster.resolvePending();
        }
        const poolBefore = scratch.pool.allocations;
        this.builder.addEvent(scratch, runs, input, scale, raster, this.getString, slot);
        slot.imageEnd = scratch.count;
        const ownMasks = scratch.pool.allocations !== poolBefore;
        this.reuse.store(slot.ev, timeMs, scratch, slot.imageStart, slot.imageEnd, slot, runs, ownMasks);
        return true;
    }
    // An event from another renderer is replayed later like one drawn here.
    /** @frameLoop */
    keepRemote(ev, timeMs, remote, slot) {
        let ownMasks = false;
        for (let i = slot.imageStart; i < slot.imageEnd; i++) {
            if (this.scratch.maskId[i] === 0)
                ownMasks = true;
        }
        const { scratch } = this;
        const { masks } = remote;
        this.reuse.store(ev, timeMs, scratch, slot.imageStart, slot.imageEnd, slot, null, ownMasks, masks);
    }
    // Sends the composites that wait for masks and are not sent yet, once the frame is known to need
    // the pool and enough of them wait for a chunk, or `last` is set. A job that fails leaves its
    // entries pending, and `resolvePending` makes them here.
    // Returns whether the frame is made by the pool.
    /** @frameLoop */
    sendChunk(last) {
        const pool = this.pool;
        const { composites } = this.raster;
        this.waitingPixels += waitingArea(composites, this.scannedEntries);
        this.scannedEntries = composites.waitingEntries.length;
        const bigJobs = this.fillKernel !== null && this.raster.bitmaps.jobPoints >= this.poolMinJobPoints;
        if (this.waitingPixels < this.poolMinArea && !bigJobs)
            return false;
        if (!last && this.waitingPixels - this.sentPixels < this.poolChunkArea)
            return false;
        if (this.sentEntries === composites.waitingEntries.length)
            return true;
        // frame-loop-ignore: only frames that need the pool build jobs
        const frame = buildJobs(composites, this.tileOrder, pool.size, this.sentEntries);
        for (let j = 0; j < frame.jobs.length; j++) {
            // frame-loop-ignore: the lists grow to the jobs of a frame
            this.flightFrames.push(frame);
            // frame-loop-ignore: the lists grow to the jobs of a frame
            this.flightJobs.push(j);
            // frame-loop-ignore: a job is one message to a worker
            this.flightRuns.push(pool.run(j, frame.jobs[j]));
        }
        this.sentEntries = composites.waitingEntries.length;
        this.sentPixels = this.waitingPixels;
        return true;
    }
    // The pool started or stopped: masks wait for it from now on, or are made on the spot.
    /** @frameLoop */
    switchRaster(defer) {
        this.raster.resolvePending();
        this.deferRaster = defer;
        this.fused = !defer && !this.twoStageOnly;
        this.raster.composites.deferred = defer;
        this.raster.bitmaps.deferFill = defer;
    }
    // A pass that did not finish leaves its jobs running. Their results are not used, the next pass
    // sends the composites again.
    abandonFlight() {
        if (this.flightRuns.length > 0) {
            for (const run of this.flightRuns)
                run.catch(() => { });
            this.flightRuns.length = 0;
            this.flightFrames.length = 0;
            this.flightJobs.length = 0;
        }
        this.sentEntries = 0;
        this.scannedEntries = 0;
        this.waitingPixels = 0;
        this.sentPixels = 0;
    }
    async makeMasks() {
        const { composites } = this.raster;
        const frames = this.flightFrames.slice();
        const jobs = this.flightJobs.slice();
        const results = await Promise.allSettled(this.flightRuns.slice());
        this.abandonFlight();
        for (let k = 0; k < results.length; k++) {
            const r = results[k];
            if (r.status === 'fulfilled') {
                applyResult(composites, frames[k], jobs[k], r.value);
            }
        }
        this.raster.resolvePending();
    }
    // The same events draw the same images while none of them changes, so the plan stays as it is.
    /** @frameLoop */
    canKeepPlan(count, timeMs) {
        if (!this.planKept || count !== this.lastCount)
            return false;
        const times = this.planTimes;
        if (timeMs < times[0] || timeMs >= times[1])
            return false;
        for (let j = 0; j < count; j++)
            if (this.active[j] !== this.lastActive[j])
                return false;
        return true;
    }
    // The times for which the active events look as they do at `timeMs`. False when one is changing.
    /** @frameLoop */
    findPlanTimes(count, timeMs) {
        let from = -Infinity;
        let until = Infinity;
        for (let j = 0; j < count; j++) {
            const ev = this.active[j];
            if (!this.reuse.isStill(ev, timeMs))
                return false;
            from = Math.max(from, this.reuse.stillFrom(ev));
            until = Math.min(until, this.reuse.stillUntil(ev));
        }
        this.planTimes[0] = from;
        this.planTimes[1] = until;
        return true;
    }
    /** Indexes of the events drawn by the last `render` call, in start order. Valid until the next call. */
    activeEvents() {
        return this.lastActive.subarray(0, this.lastCount);
    }
    /** The font descriptions the script uses and when, found per time range, for `FontManager.prefetch`. */
    fontUses() {
        return new FontUseIndex(this.ctx.program, this.ctx.eventLanguage);
    }
    /** @frameLoop */
    endFrame(active, replayed) {
        const last = this.counters.last;
        const { composites, bitmaps } = this.raster;
        const { outlines, shapeCache } = this.ctx;
        const seen = this.seen;
        last.frames = 1;
        last.setRenderMsSince(this.clock);
        last.activeEvents = active;
        last.replayedEvents = replayed;
        last.composite.hits = composites.hits - seen[0];
        last.composite.misses = composites.misses - seen[1];
        last.bitmap.hits = bitmaps.hits - seen[2];
        last.bitmap.misses = bitmaps.misses - seen[3];
        last.outline.hits = outlines.hits - seen[4];
        last.outline.misses = outlines.misses - seen[5];
        last.shape.hits = shapeCache.hits - seen[6];
        last.shape.misses = shapeCache.misses - seen[7];
        this.markSeen();
        addToTotal(this.counters);
    }
    /** @frameLoop */
    markSeen() {
        const { composites, bitmaps } = this.raster;
        const { outlines, shapeCache } = this.ctx;
        const seen = this.seen;
        seen[0] = composites.hits;
        seen[1] = composites.misses;
        seen[2] = bitmaps.hits;
        seen[3] = bitmaps.misses;
        seen[4] = outlines.hits;
        seen[5] = outlines.misses;
        seen[6] = shapeCache.hits;
        seen[7] = shapeCache.misses;
    }
    cpuMasksOf = (owner) => this.raster.composites.cpuMasks(owner);
    // The rest of ass_render_frame: layer order, collisions, then the concatenated list.
    /** @frameLoop */
    finishFrame(count, timeMs) {
        const slots = this.slots;
        CpuRenderer.sortSlots(slots, count);
        this.collisions.fixFrame(slots, count);
        const out = this.images;
        out.clear();
        out.timeMs = timeMs;
        out.frameWidth = this.width;
        out.frameHeight = this.height;
        out.cpuMasks = this.cpuMasksOf;
        const scratch = this.scratch;
        // an event that ends before the next frame has no use for a mask kept between frames
        const step = timeMs - this.finishedAt;
        const horizon = timeMs + (step > 0 && step < CpuRenderer.MAX_STEP_MS ? step : CpuRenderer.STEP_MS);
        this.finishedAt = timeMs;
        const ends = this.track.events.end;
        for (let k = 0; k < count; k++) {
            const slot = slots[k];
            if (slot.shift)
                this.shiftImages(slot.imageStart, slot.imageEnd, slot.shift);
            const lastFrame = ends[slot.ev] <= horizon;
            for (let i = slot.imageStart; i < slot.imageEnd; i++) {
                if ((scratch.color[i] & 0xff) === FULLY_TRANSPARENT)
                    continue;
                if (!scratch.width[i] || !scratch.height[i])
                    continue;
                // a mask the GPU filters has no pixels of its own, so it keeps its id
                const once = lastFrame && !scratch.owners[i];
                out.add(scratch.buffers[i], scratch.offset[i], scratch.stride[i], scratch.width[i], scratch.height[i], scratch.dstX[i], scratch.dstY[i], scratch.color[i], once ? 0 : scratch.maskId[i], once ? 0 : scratch.maskW[i], once ? 0 : scratch.maskH[i], scratch.owners[i] ?? null);
            }
        }
        out.finish();
    }
    // shift_event: moves an event's images and cuts what leaves the frame.
    /** @frameLoop */
    shiftImages(start, end, shift) {
        const s = this.scratch;
        for (let i = start; i < end; i++) {
            let y = s.dstY[i] + shift;
            let h = s.height[i];
            if (y < 0) {
                const clip = -y;
                h -= clip;
                s.offset[i] = s.offset[i] + clip * s.stride[i];
                y = 0;
            }
            if (y + h >= this.height)
                h -= y + h - this.height;
            if (h <= 0) {
                h = 0;
                y = 0;
            }
            s.dstY[i] = y;
            s.height[i] = h;
        }
    }
    // cmp_event_layer: by Layer, then ReadOrder. An insertion sort keeps it allocation free.
    /** @frameLoop */
    static sortSlots(slots, count) {
        for (let i = 1; i < count; i++) {
            const item = slots[i];
            let j = i - 1;
            while (j >= 0 && CpuRenderer.after(slots[j], item)) {
                slots[j + 1] = slots[j];
                j--;
            }
            slots[j + 1] = item;
        }
    }
    /** @frameLoop */
    static after(a, b) {
        return a.layer !== b.layer ? a.layer > b.layer : a.readOrder > b.readOrder;
    }
    /** @frameLoop */
    slot(i) {
        // frame-loop-ignore: grows once to the most events on screen
        if (i === this.slots.length)
            this.slots.push(new EventSlot());
        return this.slots[i];
    }
    /** @internal Lets go of the images kept for events that look the same, and their masks. */
    forgetKeptImages() {
        this.reuse.clear();
    }
    /** @internal The mask buffers kept for reuse. Tests only. */
    get bufferPool() {
        return this.buffers;
    }
    /** Gives the mask region back, for a renderer that is dropped. It cannot render afterwards. */
    dispose() {
        this.lease?.close();
        this.lease = null;
    }
    resetRaster() {
        this.stagedValid = false;
        // the caches are dropped with their buffers, and nothing reads them any more
        this.lease?.reset();
        this.buffers = new BufferPool(undefined, this.lease);
        if (this.poisonRecycled)
            this.buffers.poison = 0xa5;
        this.raster = new GlyphRasterContext(new Rasterizer(this.tileOrder, undefined, this.fillKernel), this.ctx.outlines, new BitmapCache(undefined, this.recycleBuffers ? this.buffers : null), new CompositeCache(undefined, this.recycleBuffers ? this.buffers : null));
        this.raster.composites.setBlurKernel(this.blurKernel);
        this.raster.composites.setMaskKernel(this.maskKernel);
        this.builder.maskKernel = this.maskKernel;
        this.raster.bitmaps.deferFill = this.deferRaster;
        if (this.outlineJobMinPoints !== undefined) {
            this.raster.bitmaps.outlineJobMinPoints = this.outlineJobMinPoints;
        }
        this.raster.composites.deferred = this.deferRaster;
        this.raster.deferFilters = this.gpuFilters;
        this.seen.fill(0, 0, 4);
        this.applyCacheLimits();
    }
    applyOptions(o) {
        this.language = checkLanguage(o.language);
        if (o.fontScale !== undefined)
            this.fontScale = checkFontScale(o.fontScale);
        if (o.margins)
            this.margins = checkMargins(o.margins);
        if (o.useMargins !== undefined)
            this.useMargins = checkBoolean('useMargins', o.useMargins);
        if (o.linePosition !== undefined)
            this.linePosition = checkLinePosition(o.linePosition);
        if (o.bottomInset !== undefined)
            this.bottomInset = checkBottomInset(o.bottomInset);
        if (o.pixelAspect !== undefined)
            this.pixelAspect = checkPixelAspect(o.pixelAspect);
        if (o.styleOverride) {
            this.userStyle = resolveUserStyle(o.styleOverride.style);
            this.overrideBits = styleOverrideBits(o.styleOverride.apply);
        }
        for (const name of ['wrapUnicode', 'bidiBrackets', 'wholeTextLayout']) {
            const enable = o.features?.[name];
            if (enable === undefined)
                continue;
            checkFeature(name, enable);
            if (name === 'bidiBrackets')
                this.ctx.bidiBrackets = enable;
            if (name === 'wholeTextLayout')
                this.ctx.wholeTextLayout = enable;
        }
    }
    applyStyleOverride() {
        const program = this.ctx.program;
        program.selectiveOverrides = this.overrideBits;
        program.overrideStyles = buildOverrideStyles(program, this.track, this.userStyle, this.overrideBits);
    }
    /** Like ass_reconfigure: new scale, empty caches and fresh collision state. */
    reconfigure() {
        this.updateScale();
        this.resetRaster();
        this.invalidateLayout();
    }
    /** Forgets kept events and collision state, for a setting that changes the layout. */
    invalidateLayout() {
        this.stagedValid = false;
        this.planKept = false;
        this.reuse.clear();
        this.moves.clear();
        this.collisions.currentRenderId++;
        this.configVersion++;
    }
    applyCacheLimits() {
        const r = resolveCacheLimits(this.limits, defaultOutlineMax());
        this.ctx.outlines.maxEntries = r.glyphMax;
        this.raster.bitmaps.maxBytes = r.bitmapBytes;
        this.raster.composites.maxBytes = r.compositeBytes;
        const poolBytes = Math.floor((r.bitmapBytes + r.compositeBytes) / BUFFER_POOL_RATIO);
        this.buffers.maxBytes = this.lean ? Math.min(poolBytes, BUFFER_POOL_BYTES) : poolBytes;
        this.buffers.slabs = !this.lean;
    }
    updateScale() {
        const info = this.track.info;
        this.scale.update({
            playResX: info.resolvedPlayResX,
            playResY: info.resolvedPlayResY,
            layoutResX: info.layoutResX,
            layoutResY: info.layoutResY,
            frameWidth: this.width,
            frameHeight: this.height,
            storageWidth: this.storageWidth ?? this.width,
            storageHeight: this.storageHeight ?? this.height,
            leftMargin: this.margins.left,
            rightMargin: this.margins.right,
            topMargin: this.margins.top,
            bottomMargin: this.margins.bottom,
            par: this.pixelAspect,
            useMargins: this.useMargins,
            scaledBorderAndShadow: info.scaledBorderAndShadow !== 0,
            lineSpacing: 0,
            linePosition: this.linePosition,
            bottomInset: this.bottomInset,
            fontSizeCoeff: this.fontScale,
        });
    }
}
