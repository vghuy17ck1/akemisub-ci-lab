// The work of the subtitle worker, apart from the worker globals so Node can run it. It loads
// tracks, owns the fonts and shapers, and draws one frame at a time into a FrameSink.
import { ShaperNotLoadedError } from '@akemisub/text';
import { AkemiSubError, isAkemiSubError } from '../errors/akemisub-error.js';
import { FontManager, UrlFontCatalog, } from '../fonts/index.js';
import { defaultOutlineMax } from '../geometry/outline-cache.js';
import { NO_NEXT_MS } from '../host/next-frame-predictor.js';
import { bufferRegionBytes, resolveCacheLimits } from '../raster/cache-limits.js';
import { MaskRegion } from '../raster/mask-region.js';
import { colorConversion } from '../render/color-matrix.js';
import { CpuRenderer, RasterPendingError } from '../render/cpu-renderer.js';
import { checkRendererSettings } from '../render/renderer-settings.js';
import { ShaperRouter } from '../shaping/index.js';
import { EventDispatcher } from './event-dispatcher.js';
import { EventGate } from './event-gate.js';
import { loadAppShaper } from './load-shaper.js';
import { checkEventCount, checkSubtitleSize } from './subtitle-limits.js';
import { WarmUp } from './warm-up.js';
const DEFAULT_PREFETCH_WINDOW_MS = 30_000;
// the part of the window the first frame of a track waits for
const FIRST_PREFETCH_WINDOW_MS = 1000;
// longest stretch of font scanning before the worker lets other messages and frames run
const PREFETCH_SLICE_MS = 4;
// default time a frame waits for font data it needs before it draws with fallbacks
const DEFAULT_FONT_WAIT_MS = 1500;
// Gives the thread back so queued messages are handled, without the timer clamp of setTimeout
const taskChannel = new MessageChannel();
const taskWaiting = [];
function nextTask() {
    return new Promise((resolve) => {
        // set on use: a handler set at load keeps a Node process that only imports core running
        taskChannel.port1.onmessage ??= () => taskWaiting.shift()?.();
        taskWaiting.push(resolve);
        taskChannel.port2.postMessage(null);
    });
}
// The longest a finished frame waits for the GPU before it is skipped as busy
const GPU_WAIT_LIMIT_MS = 100;
// How long the worker has to be idle after start before the warm-up sample begins
const WARM_UP_IDLE_MS = 20;
// Events that start this soon after the last frame are laid out and get their masks while idle
const PREPARE_AHEAD_MS = 1000;
// The longest an idle slice prepares events before it gives the thread back
const PREPARE_SLICE_MS = 2;
// Without a steady frame rate, events are prepared this long after a frame starts at most
const PREPARE_WINDOW_MS = 20;
// Two frames further apart than this are not taken for a frame rate
const PREPARE_MAX_STEP_MS = 100;
/** An error in the shape that structured clone keeps. */
export function errorData(error) {
    if (isAkemiSubError(error)) {
        return {
            code: error.code,
            message: error.message,
            ...(error.details !== undefined && { details: error.details }),
        };
    }
    return { code: 'internal', message: error instanceof Error ? error.message : String(error) };
}
function eventData(event) {
    return Object.fromEntries(Object.entries(event).map(([key, value]) => [
        key,
        value instanceof Error ? errorData(value) : value,
    ]));
}
export class SubtitleWorker {
    // the share of the time to the next request that a frame drawn ahead may take before helpers share it
    static AHEAD_FRACTION = 0.5;
    // the share of the time between frames, from the start of one, in which events are prepared
    static PREPARE_FRACTION = 0.5;
    tracks = new Map();
    current = null;
    // the plan on the canvas, so a frame that is the same plan is not drawn again
    shown = null;
    frameRequest = null;
    jobs = [];
    running = false;
    fontsDirty = false;
    lastSeq = 0;
    lastTimeMs = 0;
    // The next frame drawn ahead, kept until a frame for exactly that time asks for it.
    aheadTrack = null;
    aheadTimeMs = 0;
    aheadPlan = null;
    // changes whenever something that could alter the picture happens, so a draw in flight is dropped
    aheadGeneration = 0;
    // the time the previous frame said the next one would have
    predictedMs = NO_NEXT_MS;
    // when the last frame request with a next time came, and the wall time since the one before
    lastRequestAt = 0;
    requestGapMs = 0;
    // false after a draw ahead went unused, until a prediction is right again
    aheadTrusted = true;
    // the media time between frames, averaged, and the wall time between the last two, 0 when the
    // frames were not close
    frameStepMs = 0;
    frameGapMs = 0;
    frameStartedAt = 0;
    // the events prepared are those of `prepareTrack` from `preparePosition` in start order on
    prepareTrack = null;
    preparePosition = 0;
    prepareFromMs = 0;
    // the range whose fonts the last prefetch loaded, all of the track when no font can be fetched
    fontsReadyFromMs = 0;
    fontsReadyToMs = 0;
    width;
    height;
    storageWidth;
    storageHeight;
    prefetchFrom = 0;
    prefetchTo = 0;
    destroyed = false;
    // settings that change after init
    rendererSettings;
    colorSpace;
    cues = false;
    // the events on screen at the last frame, and what entered or left since the last report
    shownCues = new Map();
    pendingEntered = [];
    pendingExited = [];
    warmUpRunning = false;
    warmUpStopped = false;
    // the sample was drawn with text, so another run would add nothing
    warmedWithText = false;
    // set while the warm-up waits for the job loop to go idle
    warmUpResume = null;
    /** Frames the built-in warm-up sample has drawn. */
    warmUpFrames = 0;
    nextCall = 1;
    calls = new Map();
    settings;
    sink;
    post;
    fonts;
    shapers;
    rasterPool;
    gpuFilters;
    /** Draws events in the raster workers, or null. */
    helpers;
    // sent with each frame when the page asks to measure the helpers
    helperCounts;
    /** The WebAssembly kernels of this worker, null when the page did not enable them. */
    kernels;
    /** Kernel memory for mask buffers, null without kernels or when the module cannot set it aside. */
    maskRegion;
    constructor(settings, sink, post, fonts, shapers, rasterPool, kernels) {
        this.rasterPool = rasterPool;
        this.helpers =
            settings.eventWorkers && rasterPool && 'request' in rasterPool
                ? new EventDispatcher(rasterPool, fonts.store)
                : null;
        if (this.helpers)
            this.helpers.onIdleWork = () => this.pump();
        if (settings.helperDebug)
            this.helpers?.keepLog();
        this.helperCounts = settings.helperDebug ? this.helpers?.counts : undefined;
        this.kernels = kernels;
        this.maskRegion = SubtitleWorker.reserveRegion(settings, kernels);
        const filters = settings.gpuFilters;
        this.gpuFilters = (filters === true || filters === 'auto') && sink.drawsOwners === true;
        this.settings = settings;
        this.sink = sink;
        this.post = post;
        this.fonts = fonts;
        this.shapers = shapers;
        this.rendererSettings = settings.renderer ?? {};
        this.colorSpace = settings.colorMatrix;
        this.width = settings.width;
        this.height = settings.height;
        this.storageWidth = settings.storageWidth;
        this.storageHeight = settings.storageHeight;
        sink.resize(this.width, this.height);
        // a failed filter job or a lost device: the next frame of every track has CPU filtered masks
        sink.onFilterFailure?.(() => {
            this.gpuFilters = false;
            for (const t of this.tracks.values())
                t.renderer.setGpuFilters(false);
        });
        if (this.gpuFilters)
            sink.prepareFilters?.();
    }
    static reserveRegion(settings, kernels) {
        let bytes;
        try {
            const limits = resolveCacheLimits(settings.renderer?.cacheLimits ?? {}, defaultOutlineMax());
            bytes = bufferRegionBytes(limits);
        }
        catch {
            // the renderer reports the bad limit when a track is loaded
            return null;
        }
        const reserved = kernels?.handle?.reserveRegion?.(bytes);
        return reserved ? new MaskRegion(reserved.memory, reserved.base, reserved.size) : null;
    }
    /**
     * `sink` may still be on its way: the catalog and `files` load while it is made. Failed fonts
     * are reported and skipped, as with a `fonts` message.
     */
    static async create(settings, sink, post, rasterPool = null, kernels = Promise.resolve(null), files = [], unpackFont) {
        let self;
        const [ready, fonts] = await Promise.all([
            sink,
            SubtitleWorker.createFonts(settings, post, files, () => self, kernels, unpackFont),
        ]);
        const shapers = new ShaperRouter((event) => self?.post({ type: 'event', event: eventData(event) }));
        self = new SubtitleWorker(settings, ready, post, fonts, shapers, rasterPool, await kernels);
        return self;
    }
    static async createFonts(settings, post, files, worker, kernels, unpackFont) {
        const f = settings.fonts ?? {};
        const catalog = f.catalogUrl !== undefined ? await UrlFontCatalog.load(f.catalogUrl) : undefined;
        const fonts = await FontManager.create({
            ...(catalog && { catalog }),
            ...(f.lazyFonts && { lazyFonts: f.lazyFonts }),
            ...(f.defaultFamily !== undefined && { defaultFamily: f.defaultFamily }),
            ...(f.defaultFont !== undefined && { defaultFont: toFontInput(f.defaultFont) }),
            ...(f.fallbackFamilies && { fallbackFamilies: f.fallbackFamilies }),
            ...(f.searchLoadedFonts !== undefined && { searchLoadedFonts: f.searchLoadedFonts }),
            ...(f.strictFonts && { strictFonts: true }),
            ...(f.byteBudget !== undefined && { byteBudget: f.byteBudget }),
            ...(f.concurrency !== undefined && { concurrency: f.concurrency }),
            ...(f.cacheName !== undefined && { cacheName: f.cacheName }),
            ...(settings.kernels && {
                woff2Kernel: async () => (await kernels)?.handle?.woff2Kernel?.() ?? null,
            }),
            ...(unpackFont && { unpackFont }),
            ...(settings.localFonts && {
                queryLocalFonts: async () => {
                    const list = (await worker()?.call('queryLocalFonts'));
                    return list.map((font) => ({
                        ...font,
                        blob: async () => new Blob([
                            (await worker()?.call('localFontBlob', font.postscriptName)),
                        ]),
                    }));
                },
            }),
            // posted directly, so failures of `files` reach the page before the worker exists
            onEvent: (event) => post({ type: 'event', event: eventData(event) }),
            onFontsChanged: () => worker()?.fontsArrived(),
        });
        const list = await files;
        if (list.length > 0)
            await fonts.addFonts(list.map(toFontInput));
        return fonts;
    }
    /** Handles a message after `init`. Never throws: failures are posted as `error` messages. */
    handle(message) {
        if (this.destroyed)
            return;
        if (message.type !== 'frame')
            this.dropAhead();
        if (message.type === 'load' || message.type === 'select' || message.type === 'frame') {
            this.warmUpStopped = true;
            this.warmUpResume?.();
        }
        switch (message.type) {
            case 'load':
                this.load(message);
                break;
            case 'settings':
                this.enqueue(() => this.applySettings(message.ref, message.update), message.ref);
                break;
            case 'reply':
                this.reply(message.ref, message.value, message.error);
                break;
            case 'unload':
                this.enqueue(async () => this.unload(message.id));
                break;
            case 'select':
                this.enqueue(() => this.select(message.ref, message.id, message.timeMs), message.ref);
                break;
            case 'frame':
                this.requestFrame(message.seq, message.timeMs, message.nextMs ?? NO_NEXT_MS);
                break;
            case 'resize':
                this.enqueue(() => this.resize(message.width, message.height));
                break;
            case 'storage':
                this.enqueue(() => this.setStorage(message.width, message.height));
                break;
            case 'fonts':
                this.enqueue(() => this.addFonts(message.ref, message.fonts), message.ref);
                break;
            case 'shaper':
                this.enqueue(() => this.setShaper(message.ref, message.module, message.options), message.ref);
                break;
            case 'destroy':
                this.destroy();
                break;
            case 'init':
                this.post({
                    type: 'error',
                    error: { code: 'invalid-state', message: 'the worker is already initialized' },
                });
                break;
        }
    }
    /** Runs `work` between two jobs, when no frame is being made. */
    between(work) {
        return new Promise((resolve) => {
            this.enqueue(async () => {
                work();
                resolve();
            });
        });
    }
    /** The sink draws with another device now. */
    deviceChanged() {
        const filters = this.settings.gpuFilters;
        this.gpuFilters = (filters === true || filters === 'auto') && this.sink.drawsOwners === true;
        for (const t of this.tracks.values())
            t.renderer.setGpuFilters(this.gpuFilters);
        if (this.gpuFilters)
            this.sink.prepareFilters?.();
    }
    /**
     * Draws a short built-in sample on a throwaway renderer, in slices, while the worker is idle.
     * It stops for good when a track is loaded or selected or a frame is asked for, and does not
     * run with `warmUp: false`. It runs again when fonts arrive, if it had no font before.
     */
    warmUp() {
        const off = this.settings.warmUp === false || this.warmUpStopped || this.destroyed;
        if (off || this.warmUpRunning || this.warmedWithText)
            return;
        this.warmUpRunning = true;
        void this.runWarmUp();
    }
    async runWarmUp() {
        let warm;
        try {
            // a page that sends its track right after the start does not wait for the sample
            await new Promise((resolve) => setTimeout(resolve, WARM_UP_IDLE_MS));
            if (this.warmUpStopped || this.destroyed)
                return;
            const k = this.kernels?.handle;
            warm = await WarmUp.create(this.fonts, {
                tileOrder: this.rendererSettings.tileOrder ?? 4,
                ...(this.rendererSettings.cacheLimits && {
                    cacheLimits: this.rendererSettings.cacheLimits,
                }),
                ...(k?.blurKernel && { blurKernel: k.blurKernel() }),
                ...(k?.maskKernel && { maskKernel: k.maskKernel() }),
                ...(k?.fillKernel && { fillKernel: k.fillKernel(this.rendererSettings.tileOrder ?? 4) }),
            });
            while (!this.warmUpStopped && !this.destroyed && !warm.done) {
                // the page's own work goes first
                if (this.running) {
                    await new Promise((resolve) => {
                        this.warmUpResume = resolve;
                    });
                    this.warmUpResume = null;
                    continue;
                }
                await warm.slice();
                this.warmUpFrames = warm.frames;
                await nextTask();
            }
            this.warmedWithText = warm.withText && warm.done;
        }
        catch {
            // the sample only warms the code, so a failure there is not the page's problem
            this.warmUpStopped = true;
        }
        finally {
            warm?.dispose();
            this.warmUpRunning = false;
        }
    }
    // Parses a track. It is not shown until `select`.
    load(message) {
        const { ref, id, data } = message;
        try {
            checkSubtitleSize(data, this.settings);
            const s = this.settings;
            const language = message.language ?? this.rendererSettings.language;
            const storageWidth = message.storageWidth ?? this.storageWidth;
            const storageHeight = message.storageHeight ?? this.storageHeight;
            const renderer = new CpuRenderer({
                ...this.rendererSettings,
                ...(this.rasterPool && { rasterPool: this.rasterPool }),
                ...(this.maskRegion && { maskRegion: this.maskRegion }),
                gpuFilters: this.gpuFilters,
                ...(this.kernels?.handle?.blurKernel && { blurKernel: this.kernels.handle.blurKernel() }),
                ...(this.kernels?.handle?.maskKernel && { maskKernel: this.kernels.handle.maskKernel() }),
                ...(this.kernels?.handle?.drawingKernel && {
                    drawingKernel: this.kernels.handle.drawingKernel(),
                }),
                ...(this.kernels?.handle?.strokeKernel && {
                    strokeKernel: this.kernels.handle.strokeKernel(),
                }),
                ...(this.kernels?.handle?.fillKernel && {
                    fillKernel: this.kernels.handle.fillKernel(this.rendererSettings.tileOrder ?? 4),
                }),
                fonts: this.fonts,
                script: data,
                width: this.width,
                height: this.height,
                ...(storageWidth !== undefined && { storageWidth }),
                ...(storageHeight !== undefined && { storageHeight }),
                ...(language !== undefined && { language }),
                shapers: this.shapers,
                onWarning: (event) => this.post({ type: 'event', event: eventData(event) }),
            });
            checkEventCount(renderer.track.events.count, s);
            const replaced = this.tracks.get(id);
            if (replaced && replaced !== this.current)
                replaced.renderer.dispose();
            this.tracks.set(id, {
                renderer,
                uses: renderer.fontUses(),
                embedded: renderer.track.fonts,
            });
            this.post({ type: 'loaded', ref, events: renderer.track.events.count });
        }
        catch (error) {
            this.post({ type: 'error', ref, error: errorData(error) });
        }
    }
    unload(id) {
        const track = this.tracks.get(id);
        if (track && track !== this.current) {
            this.helpers?.release(track.renderer);
            track.renderer.dispose();
            this.tracks.delete(id);
        }
    }
    // Gets a track's fonts and first frame ready, and only then swaps it in. The canvas keeps the
    // old frame until then. The old track stays loaded until `unload`.
    async select(ref, id, timeMs) {
        const old = this.current;
        if (id === null) {
            this.current = null;
            this.shown = null;
            this.sink.clear();
            this.switchCues(null);
            this.post({ type: 'selected', ref });
            return;
        }
        const track = this.tracks.get(id);
        if (!track) {
            throw new AkemiSubError('invalid-argument', `no loaded track with id ${id}`, {
                details: { id },
            });
        }
        try {
            await this.fonts.setScriptFonts(track.embedded);
            this.shapers.reset();
            await this.prefetch(track, timeMs, true);
            // the renderer is new, so there is nothing to refresh in it
            this.fontsDirty = false;
            track.renderer.fontsChanged();
            await this.waitForFonts(track, timeMs);
            const plan = this.renderNow(track, timeMs) ?? (await track.renderer.render(timeMs));
            // the layout above ran while the GPU compiled, this waits for what is left of it
            await this.sink.whenWarm?.();
            this.sink.present(plan, this.matrixFor(track));
            this.shown = { track, version: plan.version };
        }
        catch (error) {
            if (old)
                await this.fonts.setScriptFonts(old.embedded);
            throw error;
        }
        this.current = track;
        this.lastTimeMs = timeMs;
        this.switchCues(track);
        this.post({ type: 'selected', ref });
        this.prefetchRest(track, timeMs);
    }
    async resize(width, height) {
        this.width = width;
        this.height = height;
        this.sink.resize(width, height);
        this.shown = null;
        for (const t of this.tracks.values())
            t.renderer.resize(width, height);
        this.redraw();
    }
    async setStorage(width, height) {
        this.storageWidth = width;
        this.storageHeight = height;
        this.shown = null;
        for (const t of this.tracks.values())
            t.renderer.setStorageSize(width, height);
        this.redraw();
    }
    async addFonts(ref, inputs) {
        await this.fonts.addFonts(inputs.map(toFontInput));
        this.fontsArrived();
        this.warmUp();
        this.post({ type: 'done', ref });
    }
    // `module` exports `createHarfBuzzShaper`, like @akemisub/shaper-harfbuzz.
    async setShaper(ref, module, options) {
        if (module === null) {
            this.shapers.setShaper(null);
        }
        else {
            this.shapers.setShaper(await loadAppShaper(module, options));
        }
        this.helpers?.setShaper(module, options);
        for (const t of this.tracks.values())
            t.renderer.fontsChanged();
        this.redraw();
        this.post({ type: 'done', ref });
    }
    // Latest wins: a request that has not started is replaced by a newer one.
    requestFrame(seq, timeMs, nextMs) {
        if (this.frameRequest)
            this.post({ type: 'dropped', seq: this.frameRequest.seq });
        if (nextMs === NO_NEXT_MS) {
            this.lastRequestAt = 0;
        }
        else {
            const now = performance.now();
            this.requestGapMs = this.lastRequestAt > 0 ? now - this.lastRequestAt : 0;
            this.lastRequestAt = now;
        }
        this.frameRequest = { seq, timeMs, nextMs };
        this.pump();
    }
    redraw() {
        this.frameRequest ??= { seq: this.lastSeq, timeMs: this.lastTimeMs, nextMs: NO_NEXT_MS };
    }
    fontsArrived() {
        this.fontsDirty = true;
        this.pump();
    }
    enqueue(job, ref) {
        this.jobs.push(async () => {
            try {
                await job();
            }
            catch (error) {
                this.post({ type: 'error', ...(ref !== undefined && { ref }), error: errorData(error) });
            }
        });
        this.pump();
    }
    pump() {
        if (this.running)
            return;
        this.running = true;
        void this.loop();
    }
    // One job or frame at a time, so no frame is drawn while a track switch is half done.
    async loop() {
        try {
            while (!this.destroyed) {
                const job = this.jobs.shift();
                if (job) {
                    this.dropAhead();
                    await job();
                    continue;
                }
                // after the frame and the one drawn ahead, and before other idle work
                if (!this.frameRequest && !this.fontsDirty && this.idleHelperStep()) {
                    await nextTask();
                    continue;
                }
                if (this.fontsDirty) {
                    this.fontsDirty = false;
                    this.dropAhead();
                    for (const t of this.tracks.values())
                        t.renderer.fontsChanged();
                    if (this.current)
                        this.redraw();
                }
                const request = this.frameRequest;
                if (!request) {
                    if (this.prepareSlice()) {
                        await nextTask();
                        continue;
                    }
                    break;
                }
                this.frameRequest = null;
                await this.drawFrame(request.seq, request.timeMs, request.nextMs);
                if (!this.frameRequest)
                    await this.drawAhead(request.timeMs, request.nextMs);
                if (!this.frameRequest)
                    this.warmPool();
                // Requests that came in during the frame wait in the message queue until this loop gives
                // the thread back. Without this a slow frame is followed by every request in turn instead
                // of by the newest one, and the picture falls further behind.
                await nextTask();
            }
        }
        finally {
            this.running = false;
            this.warmUpResume?.();
        }
    }
    rasterJobs() {
        return (this.rasterPool?.completed ?? 0) + (this.rasterPool?.drawn ?? 0);
    }
    // True while the helpers have more to prepare right now.
    idleHelperStep() {
        const track = this.current;
        if (!track || !this.helpers || this.gpuFilters)
            return false;
        return this.helpers.idleStep(track.renderer, this.rendererSettings.tileOrder ?? 4);
    }
    // The workers are loaded while this worker is idle, so the frame that needs them does not wait
    // for their boot. The first start and the start after a stop both find them loaded.
    warmPool() {
        const pool = this.rasterPool;
        if (pool?.warmWhenIdle && pool.warmed === false)
            pool.warm?.();
    }
    // The frame at `nextMs` is drawn now, while the worker is idle, and shown when it is asked for.
    async drawAhead(timeMs, nextMs) {
        const track = this.current;
        if (!track || nextMs === NO_NEXT_MS || !this.aheadTrusted || this.aheadPlan)
            return;
        const generation = this.aheadGeneration;
        try {
            this.prefetchAhead(track, nextMs);
            await this.waitForFonts(track, nextMs);
            // This frame has until the next request, not until it is shown now.
            const gapMs = this.requestGapMs > 0 ? Math.min(this.requestGapMs, nextMs - timeMs) : nextMs - timeMs;
            this.helpers?.setBudget(Math.max(EventGate.DEFAULT_MS, SubtitleWorker.AHEAD_FRACTION * gapMs));
            let plan;
            try {
                plan = await this.renderFrame(track, nextMs);
            }
            finally {
                this.helpers?.setBudget(EventGate.DEFAULT_MS);
            }
            if (generation === this.aheadGeneration && !this.destroyed) {
                this.aheadTrack = track;
                this.aheadTimeMs = nextMs;
                this.aheadPlan = plan;
            }
        }
        catch {
            // the frame reports the same failure when it is asked for
        }
    }
    // The kept frame is wrong from here on; drawing ahead waits for a right prediction.
    dropAhead(seeked = false) {
        this.aheadGeneration++;
        // the caches may have changed too, so preparing starts again from the playhead
        this.prepareTrack = null;
        if (this.aheadPlan && !seeked)
            this.aheadTrusted = false;
        this.aheadPlan = null;
        this.aheadTrack = null;
    }
    async drawFrame(seq, timeMs, nextMs) {
        const now = performance.now();
        const stepMs = timeMs - this.lastTimeMs;
        if (stepMs <= 0 || stepMs > PREPARE_MAX_STEP_MS)
            this.frameStepMs = 0;
        // frame times are whole ms, so one step is a ms off the rate
        else if (this.frameStepMs > 0)
            this.frameStepMs += (stepMs - this.frameStepMs) / 8;
        else
            this.frameStepMs = stepMs;
        const gapMs = now - this.frameStartedAt;
        this.frameGapMs = gapMs <= PREPARE_MAX_STEP_MS ? gapMs : 0;
        this.frameStartedAt = now;
        this.lastSeq = seq;
        this.lastTimeMs = timeMs;
        if (timeMs === this.predictedMs)
            this.aheadTrusted = true;
        this.predictedMs = nextMs;
        const track = this.current;
        try {
            if (!track) {
                this.post({
                    type: 'frame',
                    seq,
                    timeMs,
                    changed: false,
                    renderMs: 0,
                    presentMs: 0,
                    activeEvents: 0,
                    replayedEvents: 0,
                    cacheHits: 0,
                    cacheMisses: 0,
                    rasterJobs: this.rasterJobs(),
                });
                return;
            }
            this.prefetchAhead(track, timeMs);
            await this.waitForFonts(track, timeMs);
            const kept = this.aheadPlan;
            const keptRight = kept !== null && this.aheadTrack === track && this.aheadTimeMs === timeMs;
            // a frame the page could not guess is a seek, which does not make the guesses worse
            if (kept && !keptRight)
                this.dropAhead(nextMs === NO_NEXT_MS);
            this.aheadPlan = null;
            const plan = keptRight && kept ? kept : await this.renderFrame(track, timeMs);
            const shown = this.shown;
            const changed = !(shown && shown.track === track && shown.version === plan.version);
            let presentMs = 0;
            if (changed) {
                // The GPU may still draw the last frame. The CPU work above overlapped with it, so wait
                // for the GPU instead of dropping this frame. A newer request means this one is late, but
                // only after a wait: a frame that found the GPU free is drawn, or a render slower than the
                // step would be replaced every time and nothing would show.
                const waited = shown !== null && this.sink.ready?.() === false;
                if (waited && !(await this.gpuIdle()) && !this.frameRequest) {
                    this.post({
                        type: 'frame',
                        seq,
                        timeMs,
                        changed: false,
                        busy: true,
                        renderMs: 0,
                        presentMs: 0,
                        activeEvents: 0,
                        replayedEvents: 0,
                        cacheHits: 0,
                        cacheMisses: 0,
                        rasterJobs: this.rasterJobs(),
                    });
                    return;
                }
                if (waited && this.frameRequest) {
                    this.post({ type: 'dropped', seq });
                    return;
                }
                const presentStart = performance.now();
                this.sink.present(plan, this.matrixFor(track));
                presentMs = performance.now() - presentStart;
                this.helpers?.presented(presentMs);
                this.shown = { track, version: plan.version };
            }
            const last = track.renderer.stats.last;
            const cues = this.cues ? this.collectCues(track) : undefined;
            this.post({
                type: 'frame',
                seq,
                timeMs,
                changed,
                renderMs: last.renderMs,
                presentMs,
                activeEvents: last.activeEvents,
                replayedEvents: last.replayedEvents,
                cacheHits: last.composite.hits + last.bitmap.hits + last.outline.hits,
                cacheMisses: last.composite.misses + last.bitmap.misses + last.outline.misses,
                rasterJobs: this.rasterJobs(),
                ...(cues && { cues }),
                ...(this.helperCounts && { helperCounts: this.helperCounts }),
            });
        }
        catch (error) {
            this.post({ type: 'error', error: errorData(error) });
        }
    }
    async renderFrame(track, timeMs) {
        const { helpers } = this;
        const { renderer } = track;
        // helpers send finished masks, so the device filters none while they draw
        const tileOrder = this.rendererSettings.tileOrder ?? 4;
        if (helpers && !this.gpuFilters) {
            if (helpers.begin(renderer, tileOrder, timeMs)) {
                return helpers.render(renderer, timeMs);
            }
        }
        const plan = this.renderNow(track, timeMs) ?? (await renderer.render(timeMs));
        helpers?.measured(renderer.stats.last.renderMs);
        return plan;
    }
    // Waits until the GPU has finished the last frame. False after GPU_WAIT_LIMIT_MS, or when the
    // sink cannot wait.
    async gpuIdle() {
        if (this.sink.ready?.() !== false)
            return true;
        return (await this.sink.whenReady?.(GPU_WAIT_LIMIT_MS)) ?? false;
    }
    matrixFor(track) {
        if (!this.colorSpace)
            return undefined;
        return colorConversion(track.renderer.track.info.ycbcrMatrix, this.colorSpace);
    }
    // The events that entered and left the screen since the last report, or undefined for none.
    collectCues(track) {
        const events = track.renderer.track.events;
        const now = new Map();
        const entered = this.pendingEntered;
        const exited = this.pendingExited;
        this.pendingEntered = [];
        this.pendingExited = [];
        for (const index of track.renderer.activeEvents()) {
            const known = this.shownCues.get(index);
            if (known) {
                now.set(index, known);
                continue;
            }
            const cue = cueData(index, events.getRecord(index));
            now.set(index, cue);
            entered.push(cue);
        }
        for (const [index, cue] of this.shownCues)
            if (!now.has(index))
                exited.push(cue);
        this.shownCues = now;
        return entered.length || exited.length ? { entered, exited } : undefined;
    }
    // A new track starts with nothing on screen: what the old one showed has left, and what the
    // new one shows at its first frame has entered.
    switchCues(track) {
        if (!this.cues)
            return;
        this.pendingExited.push(...this.shownCues.values());
        this.shownCues = new Map();
        if (!track)
            return;
        const events = track.renderer.track.events;
        for (const index of track.renderer.activeEvents()) {
            const cue = cueData(index, events.getRecord(index));
            this.shownCues.set(index, cue);
            this.pendingEntered.push(cue);
        }
    }
    async applySettings(ref, update) {
        const renderer = update.renderer;
        if (renderer)
            checkRendererSettings(renderer);
        const f = update.fonts;
        const catalog = f?.catalogUrl !== undefined ? await UrlFontCatalog.load(f.catalogUrl) : undefined;
        if (renderer) {
            this.rendererSettings = { ...this.rendererSettings, ...renderer };
            for (const t of this.tracks.values())
                applyRendererSettings(t.renderer, renderer);
        }
        if (update.colorMatrix !== undefined)
            this.colorSpace = update.colorMatrix ?? undefined;
        if (update.cues !== undefined && update.cues !== this.cues) {
            this.cues = update.cues;
            // reporting starts from what is on screen now
            this.shownCues = new Map();
            this.pendingEntered = [];
            this.pendingExited = [];
            if (this.cues && this.current)
                this.switchCues(this.current);
        }
        if (f) {
            if (f.fallbackFamilies)
                this.fonts.setFallbackFamilies(f.fallbackFamilies);
            if (f.defaultFamily !== undefined || f.lazyFonts || catalog) {
                this.fonts.configure({
                    ...(f.defaultFamily !== undefined && { defaultFamily: f.defaultFamily ?? undefined }),
                    ...(f.lazyFonts && { lazyFonts: f.lazyFonts }),
                    ...(catalog && { catalog }),
                });
                // fonts the new sources can fetch are prefetched from the next frame
                this.prefetchTo = 0;
                this.fontsReadyToMs = 0;
            }
        }
        this.shown = null;
        this.redraw();
        this.post({ type: 'done', ref });
    }
    /** Asks the page for something only it can do, like reading local fonts. */
    call(method, arg) {
        const ref = this.nextCall++;
        return new Promise((resolve, reject) => {
            this.calls.set(ref, { resolve, reject });
            this.post({ type: 'call', ref, method, ...(arg !== undefined && { arg }) });
        });
    }
    reply(ref, value, error) {
        const call = this.calls.get(ref);
        this.calls.delete(ref);
        if (error)
            call?.reject(new Error(error.message));
        else
            call?.resolve(value);
    }
    // Lays out the events that start soon, while the worker is idle, so their first frame finds their
    // shapes, outlines and masks in the renderer's caches. True when the slice ran out of time and
    // there is more to prepare.
    /** @frameLoop */
    prepareSlice() {
        const track = this.current;
        if (!track || this.destroyed || this.fonts.isLoading())
            return false;
        const started = performance.now();
        const windowMs = this.frameGapMs > 0 ? SubtitleWorker.PREPARE_FRACTION * this.frameGapMs : PREPARE_WINDOW_MS;
        // the rest of the time to the next frame stays free for it
        if (started - this.frameStartedAt > windowMs)
            return false;
        const { renderer, uses } = track;
        const events = renderer.track.events;
        const fromMs = this.aheadPlan ? this.aheadTimeMs : this.lastTimeMs;
        if (track !== this.prepareTrack || fromMs < this.prepareFromMs) {
            this.prepareTrack = track;
            this.preparePosition = uses.firstStartAfter(fromMs);
        }
        this.prepareFromMs = fromMs;
        let ev = uses.eventInStartOrder(this.preparePosition);
        if (ev >= 0 && events.start[ev] <= fromMs) {
            this.preparePosition = uses.firstStartAfter(fromMs);
            ev = uses.eventInStartOrder(this.preparePosition);
        }
        const untilMs = fromMs + PREPARE_AHEAD_MS;
        while (ev >= 0) {
            const startMs = events.start[ev];
            if (startMs > untilMs)
                return false;
            // a font that is not loaded yet would be replaced by a fallback in the caches
            if (startMs < this.fontsReadyFromMs || startMs >= this.fontsReadyToMs)
                return false;
            if (events.end[ev] > startMs) {
                try {
                    if (!renderer.prepareEvent(ev, this.firstFrameMs(startMs)))
                        return false;
                }
                catch {
                    // the frame that shows the event reports the same failure
                }
                // the event asked for a font that is not loaded, so the rest waits for it
                if (this.fonts.isLoading()) {
                    this.preparePosition++;
                    return false;
                }
            }
            this.preparePosition++;
            if (performance.now() - started >= PREPARE_SLICE_MS)
                return true;
            ev = uses.eventInStartOrder(this.preparePosition);
        }
        return false;
    }
    // The time of the first frame at or after `startMs`, at the rate of the last frames.
    /** @frameLoop */
    firstFrameMs(startMs) {
        const stepMs = this.frameStepMs;
        if (stepMs <= 0)
            return startMs;
        return Math.floor(this.lastTimeMs + Math.ceil((startMs - this.lastTimeMs) / stepMs) * stepMs);
    }
    // Waits for the faces of the events active at `timeMs`, not for those of later events.
    async waitForFonts(track, timeMs) {
        if (!this.fonts.isLoading())
            return;
        const active = track.uses
            .between(timeMs, timeMs + 1)
            .filter((u) => u.startMs <= timeMs && timeMs < u.endMs);
        await this.fonts.waitForUses(active, this.settings.fontWaitMs ?? DEFAULT_FONT_WAIT_MS);
    }
    // Fetches the fonts of the next stretch of the track, before playback gets there.
    prefetchAhead(track, timeMs) {
        const window = this.settings.prefetchWindowMs ?? DEFAULT_PREFETCH_WINDOW_MS;
        if (timeMs >= this.prefetchFrom && timeMs < this.prefetchTo - window / 3)
            return;
        void this.prefetch(track, timeMs, false);
    }
    async prefetch(track, timeMs, wait) {
        const window = this.settings.prefetchWindowMs ?? DEFAULT_PREFETCH_WINDOW_MS;
        this.prefetchFrom = timeMs;
        this.prefetchTo = timeMs + window;
        if (wait) {
            // The first frame needs the fonts near the playhead, `prefetchRest` follows it. With every
            // font given none can arrive, so the frame does not wait for the scan.
            if (this.fonts.canFetch()) {
                const first = Math.min(window, FIRST_PREFETCH_WINDOW_MS);
                await this.prefetchRange(track, timeMs, timeMs + first);
            }
            return;
        }
        this.prefetchRest(track, timeMs);
    }
    prefetchRest(track, timeMs) {
        const window = this.settings.prefetchWindowMs ?? DEFAULT_PREFETCH_WINDOW_MS;
        this.prefetchRange(track, timeMs, timeMs + window).catch(() => { });
    }
    async prefetchRange(track, fromMs, toMs) {
        await track.uses.prepare(fromMs, toMs, PREFETCH_SLICE_MS);
        // with every font given there is nothing to load
        if (!this.fonts.canFetch()) {
            this.fontsReadyFromMs = Number.NEGATIVE_INFINITY;
            this.fontsReadyToMs = Number.POSITIVE_INFINITY;
            return;
        }
        await this.fonts.prefetch(track.uses.between(fromMs, toMs), fromMs, toMs);
        this.fontsReadyFromMs = fromMs;
        this.fontsReadyToMs = toMs;
    }
    // The frame without waiting, or undefined when a shaper is not loaded yet and `render` must wait.
    renderNow(track, timeMs) {
        try {
            return track.renderer.renderNow(timeMs);
        }
        catch (error) {
            if (error instanceof ShaperNotLoadedError || error instanceof RasterPendingError)
                return undefined;
            throw error;
        }
    }
    destroy() {
        this.destroyed = true;
        this.frameRequest = null;
        this.jobs.length = 0;
        for (const t of this.tracks.values())
            t.renderer.dispose();
        this.tracks.clear();
        this.current = null;
        this.shown = null;
        this.sink.clear();
        this.rasterPool?.destroy?.();
    }
}
function toFontInput(input) {
    return typeof input === 'string' ? input : { name: input.name, data: new Uint8Array(input.data) };
}
function cueData(index, event) {
    return {
        index,
        startMs: event.Start,
        endMs: event.Start + event.Duration,
        layer: event.Layer,
        text: event.Text,
    };
}
// Applies the settings that changed to a renderer, with the setters libass users know.
function applyRendererSettings(renderer, s) {
    if (s.fontScale !== undefined)
        renderer.setFontScale(s.fontScale);
    if (s.margins) {
        renderer.setMargins(s.margins.top, s.margins.bottom, s.margins.left, s.margins.right);
    }
    if (s.useMargins !== undefined)
        renderer.setUseMargins(s.useMargins);
    if (s.linePosition !== undefined)
        renderer.setLinePosition(s.linePosition);
    if (s.bottomInset !== undefined)
        renderer.setBottomInset(s.bottomInset);
    if (s.pixelAspect !== undefined)
        renderer.setPixelAspect(s.pixelAspect);
    if (s.styleOverride)
        renderer.setStyleOverride(s.styleOverride.style, s.styleOverride.apply);
    if (s.cacheLimits) {
        renderer.setCacheLimits(s.cacheLimits.glyphMax ?? 0, s.cacheLimits.bitmapMaxMegabytes ?? 0);
    }
    for (const [name, enable] of Object.entries(s.features ?? {})) {
        if (enable === undefined)
            continue;
        renderer.setFeature(name, enable);
    }
    if ('language' in s)
        renderer.setLanguage(s.language);
}
