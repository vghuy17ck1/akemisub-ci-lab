// The public engine: ties a <video> and a container to the subtitle worker (spec 01 section 4).
// Nothing here touches the DOM or workers at import time, so it is safe to import on a server.
import { parseAssAsync } from '../ass/parser.js';
import { CaptionRenderer, parseCaptionByteStream, parseCaptionStream, } from '../captions/index.js';
import { captionsFromTrack, LiveTrackWatcher } from '../captions/live-track.js';
import { assToNativeCues } from '../captions/native/ass-to-cues.js';
import { captionCuesToNative, supportsVttRegions } from '../captions/native/caption-cues.js';
import { NativeCueFallback, supportsNativeCues } from '../captions/native/native-fallback.js';
import { hideNativeCues } from '../captions/native/native-hide.js';
import { AkemiSubError } from '../errors/akemisub-error.js';
import { NO_NEXT_MS } from '../host/next-frame-predictor.js';
import { VideoHost } from '../host/video-host.js';
import { backendCandidates } from '../render/backend-probe.js';
import { BackendType } from '../render/frame-payload.js';
import { checkBoolean, checkLanguage } from '../render/renderer-settings.js';
import { toError, WorkerClient } from '../worker/worker-client.js';
import { streamHasData } from '../worker/worker-end.js';
import { autoRasterWorkers, cacheLimitsForDevice } from './engine-limits.js';
import { absoluteUrl, checkEngineSettings, checkNativeFallback, checkRasterWorkers, checkWasmKernels, URL_LIKE, workerKernels, workerUpdate, } from './engine-options.js';
import { pickSettings } from './option-diff.js';
import { detectTrackType } from './track-type.js';
import { TypedEmitter } from './typed-emitter.js';
const NO_MARGINS = { top: 0, bottom: 0, left: 0, right: 0 };
const MAX_RESTARTS = 3;
const RESTART_WINDOW_MS = 60_000;
const DEFAULT_STATS_INTERVAL_MS = 1000;
const DEFAULT_SLOW_FRAME_MS = 50;
const FAST_FRAMES_TO_RECOVER = 30;
const DROP_REPORT_MS = 1000;
// how long after a frame skipped for a busy GPU the same time is asked for again
const GPU_BUSY_RETRY_MS = 8;
export class SubtitleEngine {
    options;
    emitter = new TypedEmitter();
    settings;
    client;
    canvas;
    bootstrapCanvas = null; // shown while WebGPU starts
    host;
    ownsHost;
    hostListeners = [];
    width = 1;
    height = 1;
    tracks = new Map();
    selectedId = null;
    // true while the worker has an ASS or SSA track selected
    workerSelected = false;
    captionRenderer = null;
    liveWatcher = null;
    showNative = null;
    fallback = null;
    // counts selections, so a conversion that finishes late is dropped
    fallbackToken = 0;
    stopping;
    fallbackTrack = null;
    // the margins last sent for the black bars
    sentBars = '';
    // the inset last sent to the worker, in frame pixels
    sentInset = 0;
    nextTrack = 1;
    lastMediaMs = 0;
    lastNextMs = NO_NEXT_MS;
    fontFiles = [];
    lazyFonts;
    catalogUrl;
    shaper = null;
    backend;
    wantsCues = false;
    statsTimer;
    recovering = null;
    crashTimes = [];
    destroyed = false;
    failed = false;
    // counters behind stats()
    requested = 0;
    drawn = 0;
    unchanged = 0;
    dropped = 0;
    gpuBusy = 0;
    retrying = false;
    retrySeq = -1; // the frame asked for again after a busy skip, counted once already
    retryTimer;
    droppedUnreported = 0;
    lastDropReport = 0;
    lastRenderMs = 0;
    renderMsSum = 0;
    /** @internal The last counts of the event helpers, for a measuring page. */
    helperCounts;
    presentMsSum = 0;
    renderCount = 0;
    maxRenderMs = 0;
    activeEvents = 0;
    replayedEvents = 0;
    cacheHits = 0;
    cacheMisses = 0;
    rasterJobs = 0;
    // the worker's own running count, which starts again with each worker
    workerRasterJobs = 0;
    restarts = 0;
    // keyed by thread and index, so a report that arrives twice replaces the first
    kernelReports = new Map();
    // tiers that lost their context for good, which the next worker does not try
    lostBackends = [];
    slow = false;
    fastRun = 0;
    constructor(options, host, ownsHost) {
        this.options = options;
        this.settings = pickSettings(options);
        this.host = host;
        this.ownsHost = ownsHost;
        this.emitter.onListening = (type, listening) => this.listeningChanged(type, listening);
    }
    /**
     * Starts the worker and the canvas. Rejects with `not-supported` when the browser cannot give a
     * canvas to a worker, and with `invalid-argument` for a bad option.
     */
    static async create(options) {
        if (typeof document === 'undefined' || typeof Worker === 'undefined') {
            throw new AkemiSubError('not-supported', 'the engine needs a browser with workers');
        }
        if (!('transferControlToOffscreen' in HTMLCanvasElement.prototype)) {
            throw new AkemiSubError('not-supported', 'this browser cannot give a canvas to a worker (transferControlToOffscreen)');
        }
        if (!options.host && (!options.video || !options.container)) {
            throw new AkemiSubError('invalid-argument', 'a host, or a video and a container, is required');
        }
        // throws for an unknown tier
        backendCandidates(options.backend ?? 'auto');
        checkEngineSettings(options);
        checkRasterWorkers(options.rasterWorkers);
        checkWasmKernels(options.wasmKernels);
        checkNativeFallback(options.nativeFallback);
        if (options.warmUp !== undefined)
            checkBoolean('warmUp', options.warmUp);
        if (options.maxSubtitleBytes !== undefined)
            checkLimit('maxSubtitleBytes', options.maxSubtitleBytes);
        if (options.maxEvents !== undefined)
            checkLimit('maxEvents', options.maxEvents);
        const maxHeight = options.maxRenderHeight;
        if (maxHeight !== undefined && (!Number.isInteger(maxHeight) || maxHeight < 1)) {
            throw new AkemiSubError('invalid-argument', 'maxRenderHeight must be a positive integer', {
                details: { maxRenderHeight: maxHeight },
            });
        }
        const host = options.host ??
            VideoHost.create({
                video: options.video,
                container: options.container,
                ...(maxHeight !== undefined && { maxRenderHeight: maxHeight }),
                ...(options.targetFps !== undefined && { targetFps: options.targetFps }),
            });
        const engine = new SubtitleEngine(options, host, options.host === undefined);
        try {
            if (options.fonts)
                engine.rememberFonts(options.fonts);
            engine.measure();
            await engine.startClient();
            engine.selectBackend('start');
        }
        catch (error) {
            if (engine.ownsHost)
                host.destroy();
            throw error;
        }
        engine.startFallback();
        engine.hostListeners.push(host.on('rect', () => engine.resized()), host.on('storage', () => engine.storageChanged()), host.on('color', () => engine.hostColorChanged()), host.onFrame((ms, nextMs) => engine.onTime(ms, nextMs)));
        const loaded = () => streamHasData();
        host.video.addEventListener('loadeddata', loaded);
        engine.hostListeners.push(() => host.video.removeEventListener('loadeddata', loaded));
        // the video may have got its data while the worker started
        if (host.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA)
            streamHasData();
        // the host may have measured again while the worker started
        engine.resized();
        host.requestFrame();
        return engine;
    }
    /** The loaded track that is shown, or null. */
    get selected() {
        const entry = this.selectedId === null ? undefined : this.tracks.get(this.selectedId);
        return entry ? toTrack(entry) : null;
    }
    on(type, listener) {
        return this.emitter.on(type, listener);
    }
    off(type, listener) {
        this.emitter.off(type, listener);
    }
    /**
     * Loads a track into the worker without showing it. Rejects with `unknown-track-type`,
     * `track-load-failed`, `too-large` or `ass-invalid-script`. SRT and WebVTT are parsed here and
     * shown by the caption renderer when selected; parse problems come as `error` events.
     */
    async load(source) {
        await this.ready();
        const given = [source.url, source.text, source.data, source.track].filter((v) => v !== undefined).length;
        if (given !== 1) {
            throw new AkemiSubError('invalid-argument', 'give exactly one of url, text, data or track');
        }
        if (source.track)
            return this.loadLive(source.track, checkLanguage(source.lang));
        const language = checkLanguage(source.lang);
        const data = source.url !== undefined
            ? await this.fetchTrack(source)
            : (source.text ?? toBytes(source.data));
        const type = detectTrackType({
            type: source.type,
            url: source.url === undefined ? undefined : String(source.url),
            content: data,
        });
        if (type === 'srt' || type === 'vtt') {
            const captions = await this.parseCaptions(type, data);
            const entry = {
                id: this.nextTrack++,
                type,
                data: '',
                captions,
                live: null,
                nativeCues: null,
                nativeSkipped: null,
                language,
                events: captions.cues.length,
                workerId: -1,
            };
            this.tracks.set(entry.id, entry);
            return toTrack(entry);
        }
        const loaded = await this.client.load(data, {
            ...(language !== undefined && { language }),
            ...this.storageSize(),
        });
        const entry = {
            id: this.nextTrack++,
            type,
            data,
            captions: null,
            live: null,
            nativeCues: null,
            nativeSkipped: null,
            language,
            events: loaded.events,
            workerId: loaded.id,
        };
        this.tracks.set(entry.id, entry);
        return toTrack(entry);
    }
    loadLive(track, language) {
        const captions = captionsFromTrack(track);
        const entry = {
            id: this.nextTrack++,
            type: 'vtt',
            data: '',
            captions,
            live: track,
            nativeCues: null,
            nativeSkipped: null,
            language: language ?? (track.language || undefined),
            events: captions.cues.length,
            workerId: -1,
        };
        this.tracks.set(entry.id, entry);
        return toTrack(entry);
    }
    /** Shows a loaded track, or nothing for null. The old frame stays until the new one is ready. */
    async select(track) {
        await this.ready();
        const entry = track === null ? undefined : this.tracks.get(track.id);
        if (track !== null && !entry) {
            throw new AkemiSubError('invalid-argument', 'the track is not loaded in this engine', {
                details: { id: track.id },
            });
        }
        const captions = entry?.captions ?? null;
        // the worker shows ASS and SSA, the caption renderer shows SRT and WebVTT, never both
        await this.client.select(captions === null ? (entry?.workerId ?? null) : null, this.frameTime());
        this.workerSelected = entry !== undefined && captions === null;
        this.captionRenderer?.destroy();
        this.captionRenderer = null;
        this.stopLive();
        this.selectedId = entry?.id ?? null;
        if (entry?.live) {
            // the cues are read again, they may have changed since the track was loaded
            this.showCaptions(entry, captionsFromTrack(entry.live));
            this.watchLive(entry.live);
        }
        else if (entry && captions)
            this.showCaptions(entry, captions);
        // a live track is already a native track, so the fallback has nothing to add
        this.selectFallback(entry?.live ? undefined : entry);
        this.sendFrame();
    }
    watchLive(track) {
        this.liveWatcher = new LiveTrackWatcher(track, (captions) => this.captionRenderer?.setCaptions(captions));
        this.showNative = hideNativeCues(this.host.video);
    }
    // Stops watching the live track and lets the browser draw its cues again
    stopLive() {
        this.liveWatcher?.destroy();
        this.liveWatcher = null;
        this.showNative?.();
        this.showNative = null;
    }
    /** Frees a loaded track. A shown track is deselected first. */
    async unload(track) {
        await this.ready();
        const entry = this.tracks.get(track.id);
        if (!entry)
            return;
        if (this.selectedId === entry.id)
            await this.select(null);
        if (entry.captions === null)
            this.client.unload(entry.workerId);
        this.tracks.delete(entry.id);
    }
    /** Adds fonts, lazy fonts or a catalog. Fonts add to those already there. */
    async setFonts(sources) {
        await this.ready();
        const fonts = this.rememberFonts(sources, true);
        const update = {
            ...(this.lazyFonts && sources.lazyFonts && { lazyFonts: this.lazyFonts }),
            ...(this.catalogUrl && sources.catalog !== undefined && { catalogUrl: this.catalogUrl }),
        };
        if (Object.keys(update).length > 0)
            await this.client.updateSettings({ fonts: update });
        if (fonts.length > 0)
            await this.client.addFonts(fonts, true);
    }
    /** Changes settings. Bad values throw `invalid-argument` and change nothing. */
    async setOptions(update) {
        this.assertAlive();
        checkEngineSettings(update);
        await this.ready();
        this.settings = { ...this.settings, ...pickSettings(update) };
        let message = workerUpdate(update);
        // the margins the worker uses include the bars, so they are sent again with any of these
        if (update.useBlackBars !== undefined || update.margins || update.useMargins !== undefined) {
            const { margins, useMargins } = this.layoutMargins();
            message = { ...message, renderer: { ...message.renderer, margins, useMargins } };
            this.sentBars = '';
        }
        if (Object.keys(message).length > 0)
            await this.client.updateSettings(message);
        if (update.useBlackBars !== undefined)
            this.barsChanged(update.useBlackBars);
        if (update.bottomInset !== undefined) {
            this.captionRenderer?.setBottomInset(update.bottomInset);
            this.sendInset();
            this.sendFrame();
        }
        if (update.timeOffset !== undefined) {
            this.fallback?.setTimeOffset(update.timeOffset);
            this.captionRenderer?.setTimeOffset(update.timeOffset);
            this.sendFrame();
        }
        if (update.userStyle !== undefined)
            this.captionRenderer?.setUserStyle(update.userStyle);
    }
    /** Sets the look of SRT and WebVTT captions, replacing the earlier look. ASS ignores it. */
    setUserStyle(style) {
        this.assertAlive();
        if (style === undefined)
            return;
        checkEngineSettings({ userStyle: style });
        this.settings = { ...this.settings, userStyle: style };
        this.captionRenderer?.setUserStyle(style);
    }
    /**
     * Registers an extra shaper for scripts the built-in one is not verified for, or removes it with
     * null. The worker imports the module, so pass a URL, not a package name.
     */
    async setShaper(shaper) {
        await this.ready();
        await this.client.setShaper(...shaperMessage(shaper));
        this.shaper = shaper;
    }
    /**
     * Gives the native fallback another track of the player to write cues to, or null for a track
     * of its own. For players that list one placeholder track per subtitle track, so the cues go to
     * the placeholder that is selected. Does nothing when the fallback is off.
     */
    setNativeFallbackTrack(track) {
        this.assertAlive();
        if (track !== null)
            checkNativeFallback({ track });
        if (!this.fallback)
            return;
        this.fallbackTrack = track;
        this.fallback.setProvidedTrack(track);
        this.emitFallback();
    }
    /** Counters since the engine started. */
    stats() {
        return {
            backend: this.backend,
            framesRequested: this.requested,
            framesDrawn: this.drawn,
            framesUnchanged: this.unchanged,
            framesDropped: this.dropped,
            framesGpuBusy: this.gpuBusy,
            lastRenderMs: this.lastRenderMs,
            averageRenderMs: this.renderCount === 0 ? 0 : this.renderMsSum / this.renderCount,
            averagePresentMs: this.renderCount === 0 ? 0 : this.presentMsSum / this.renderCount,
            maxRenderMs: this.maxRenderMs,
            activeEvents: this.activeEvents,
            replayedEvents: this.replayedEvents,
            cacheHits: this.cacheHits,
            cacheMisses: this.cacheMisses,
            rasterJobs: this.rasterJobs,
            workerRestarts: this.restarts,
            kernels: [...this.kernelReports.values()],
        };
    }
    /** Draws the frame for the current video time again. */
    refresh() {
        if (!this.destroyed)
            this.host.requestFrame();
    }
    /**
     * Stops the worker, removes the canvas and frees everything. Safe to call twice. The promise
     * resolves when the worker released its device, or after 500 ms. The worker itself ends later:
     * 1 s after a video of an engine has new data, else after 30 s.
     */
    destroy() {
        if (this.stopping)
            return this.stopping;
        this.destroyed = true;
        for (const stop of this.hostListeners.splice(0))
            stop();
        if (this.ownsHost)
            this.host.destroy();
        clearInterval(this.statsTimer);
        clearTimeout(this.retryTimer);
        this.captionRenderer?.destroy();
        this.captionRenderer = null;
        this.stopLive();
        this.fallbackToken++;
        this.fallback?.destroy();
        this.fallback = null;
        this.stopping = this.client?.destroy(true, this.host.video) ?? Promise.resolve();
        this.removeCanvases();
        this.tracks.clear();
        this.emitter.clear();
        return this.stopping;
    }
    // ---- native fallback ----
    startFallback() {
        const option = this.options.nativeFallback;
        if (option === false || !supportsNativeCues())
            return;
        const settings = option === true || option === undefined ? {} : option;
        this.fallbackTrack = settings.track ?? null;
        this.fallback = new NativeCueFallback(this.host, settings, () => this.emitFallback());
        this.fallback.setTimeOffset(this.settings.timeOffset ?? 0);
    }
    selectFallback(entry) {
        const fallback = this.fallback;
        if (!fallback)
            return;
        const token = ++this.fallbackToken;
        if (entry === undefined) {
            fallback.setCues(null);
            this.emitFallback();
            return;
        }
        if (entry.nativeCues !== null) {
            fallback.setCues(entry.nativeCues, entry.language);
            this.emitFallback();
            return;
        }
        if (entry.captions !== null) {
            // the old track's cues come off the native track while the new ones are made
            fallback.setCues(null);
            void this.convertForFallback(entry, token);
            return;
        }
        // ASS is parsed again for its cues, so that waits until a native presentation needs them
        fallback.setCuesOnDemand(() => void this.convertForFallback(entry, token), entry.language);
        this.emitFallback();
    }
    async convertForFallback(entry, token) {
        try {
            if (entry.captions !== null) {
                entry.nativeCues = captionCuesToNative(entry.captions.cues, supportsVttRegions());
            }
            else {
                const option = this.options.nativeFallback;
                const ass = typeof option === 'object' ? option.ass : undefined;
                const track = await parseAssAsync(entry.data);
                const result = await assToNativeCues(track, ass);
                entry.nativeCues = result.cues;
                entry.nativeSkipped = result.skipped;
            }
        }
        catch (error) {
            if (!this.destroyed) {
                const failure = error instanceof AkemiSubError
                    ? error
                    : new AkemiSubError('track-load-failed', 'could not make native cues', {
                        cause: error,
                    });
                this.emitter.emit('error', { type: 'error', error: failure });
            }
            return;
        }
        if (this.destroyed || token !== this.fallbackToken)
            return;
        this.fallback?.setCues(entry.nativeCues, entry.language);
        this.emitFallback();
    }
    emitFallback() {
        const fallback = this.fallback;
        if (!fallback || this.destroyed)
            return;
        const entry = this.selectedId === null ? undefined : this.tracks.get(this.selectedId);
        this.emitter.emit('native-fallback', {
            type: 'native-fallback',
            active: fallback.active,
            source: this.fallbackTrack === null ? 'own' : 'provided',
            cues: entry?.nativeCues?.length ?? 0,
            skipped: entry?.nativeSkipped ?? null,
            rejected: fallback.rejected,
        });
    }
    // ---- SRT and WebVTT ----
    parseCaptions(format, data) {
        const options = {
            format,
            onError: (event) => this.emitter.emit('error', event),
        };
        if (typeof data === 'string') {
            const stream = new ReadableStream({
                start(controller) {
                    controller.enqueue(data);
                    controller.close();
                },
            });
            return parseCaptionStream(stream, options);
        }
        const stream = new ReadableStream({
            start(controller) {
                controller.enqueue(data);
                controller.close();
            },
        });
        return parseCaptionByteStream(stream, options);
    }
    showCaptions(entry, captions) {
        const userStyle = this.settings.userStyle;
        this.captionRenderer = CaptionRenderer.create({
            host: this.host,
            captions,
            timeOffset: this.settings.timeOffset ?? 0,
            useBlackBars: this.settings.useBlackBars === true,
            bottomInset: this.settings.bottomInset ?? 0,
            ...(userStyle !== undefined && { userStyle }),
            ...(entry.language !== undefined && { language: entry.language }),
        });
    }
    // ---- worker and canvas ----
    async startClient() {
        this.kernelReports.clear();
        this.workerRasterJobs = 0;
        const fonts = toWorkerFonts(this.fontFiles);
        const canvas = this.addCanvas();
        this.canvas = canvas;
        const init = this.workerInit();
        const bootstrap = this.wantsBootstrap(init) ? this.addCanvas() : null;
        this.bootstrapCanvas = bootstrap;
        if (bootstrap)
            canvas.style.visibility = 'hidden';
        this.placeCanvas();
        const { workerUrl, createWorker, createRasterWorker } = this.options;
        const clientOptions = {
            init,
            createCanvas: () => canvas.transferControlToOffscreen(),
            ...(bootstrap && {
                createBootstrapCanvas: () => bootstrap.transferControlToOffscreen(),
                onBackend: (which) => this.showCanvas(canvas, which),
            }),
            fonts,
            ...(createRasterWorker && { createRasterWorker }),
            ...this.fontWorkerOption(),
            ...(createWorker
                ? { createWorker }
                : workerUrl !== undefined && {
                    createWorker: () => new Worker(absoluteUrl(workerUrl), { type: 'module' }),
                }),
            onEvent: (event) => this.workerEvent(event),
            onKernels: (report) => this.kernelReports.set(`${report.thread}:${report.index}`, report),
            onFrame: (frame) => this.frameDone(frame),
            onDropped: () => this.frameDropped(),
            onError: (error) => this.emitter.emit('error', { type: 'error', error }),
            onCrash: (error) => void this.recover(error),
            onBackendLost: (reason, permanent, backend) => this.backendLost(reason, permanent, backend),
            onCall: (method, arg) => this.answerCall(method, arg),
        };
        try {
            this.client = await WorkerClient.start(clientOptions);
        }
        catch (error) {
            this.removeCanvases();
            throw error;
        }
        if (this.destroyed) {
            // destroy() ran while the worker started, and it has not seen this client
            this.stopping = this.client.destroy(true, this.host.video);
            this.removeCanvases();
            return;
        }
        // the worker could not use the bootstrap canvas and waited for its device
        if (this.client.backend !== undefined)
            this.dropBootstrap();
        this.sentBars = '';
        this.sendBars();
        this.sendInset();
        if (this.wantsCues)
            void this.client.updateSettings({ cues: true }).catch(() => { });
    }
    fontWorkerOption() {
        const { createFontWorker, fontWorkerUrl, workerUrl, createWorker } = this.options;
        if (createFontWorker)
            return { createFontWorker };
        if (fontWorkerUrl !== undefined) {
            return {
                createFontWorker: () => new Worker(absoluteUrl(fontWorkerUrl), { type: 'module' }),
            };
        }
        // an app that hosts the worker itself may not have the module beside the engine
        if (workerUrl !== undefined || createWorker)
            return {};
        return { createFontWorker: WorkerClient.defaultFontWorker };
    }
    // The raster worker count: a number as given, 'auto' by probing the device.
    // With no raster workers the WebGPU device filters the masks, unless `gpuFilters` says otherwise.
    rasterInit() {
        const o = this.options;
        const wanted = o.rasterWorkers ?? 'auto';
        const nav = navigator;
        const rasterWorkers = wanted === 'auto'
            ? autoRasterWorkers({
                hardwareConcurrency: nav.hardwareConcurrency,
                deviceMemory: nav.deviceMemory,
                moduleWorkers: typeof Worker !== 'undefined',
                transferables: typeof structuredClone === 'function',
            })
            : wanted;
        if (rasterWorkers === 0)
            return { gpuFilters: o.gpuFilters ?? 'auto' };
        return {
            rasterWorkers,
            // the raster workers also draw whole events of heavy frames
            eventWorkers: true,
            // set by a measuring page before it makes the engine
            ...(globalThis.akemiSubHelperDebug && {
                helperDebug: true,
            }),
            ...(o.gpuFilters && { gpuFilters: true }),
            // an app that hosts the layout worker itself may not have the raster module beside the engine
            ...((o.createRasterWorker ||
                o.rasterWorkerUrl !== undefined ||
                (o.workerUrl === undefined && !o.createWorker)) && { rasterFromPage: true }),
            ...(o.rasterWorkerUrl !== undefined &&
                !o.createRasterWorker && { rasterWorkerUrl: absoluteUrl(o.rasterWorkerUrl) }),
        };
    }
    workerInit() {
        const o = this.options;
        const update = workerUpdate(this.withHostDefaults());
        const deviceMemory = navigator.deviceMemory;
        const cacheLimits = this.settings.cacheLimits ?? cacheLimitsForDevice(deviceMemory);
        this.sentInset = this.insetFrame();
        const renderer = {
            ...update.renderer,
            ...(cacheLimits && { cacheLimits }),
            ...(this.sentInset > 0 && { bottomInset: this.sentInset }),
        };
        const { defaultFamily, ...otherFonts } = update.fonts ?? {};
        const fonts = {
            ...otherFonts,
            ...(typeof defaultFamily === 'string' && { defaultFamily }),
            ...(this.catalogUrl && { catalogUrl: this.catalogUrl }),
            ...(this.lazyFonts && { lazyFonts: this.lazyFonts }),
            ...(o.strictFonts && { strictFonts: true }),
        };
        return {
            width: this.width,
            height: this.height,
            ...(o.backend !== undefined && { backend: o.backend }),
            ...(this.lostBackends.length > 0 && { exclude: this.lostBackends }),
            ...this.storageSize(),
            ...(o.maxSubtitleBytes !== undefined && { maxSubtitleBytes: o.maxSubtitleBytes }),
            ...(o.maxEvents !== undefined && { maxEvents: o.maxEvents }),
            ...(Object.keys(fonts).length > 0 && { fonts }),
            renderer,
            ...this.rasterInit(),
            ...(o.wasmKernels && { kernels: workerKernels(o.wasmKernels) }),
            ...(o.warmUp === false && { warmUp: false }),
            ...(update.colorMatrix != null && { colorMatrix: update.colorMatrix }),
            ...(o.localFonts && 'queryLocalFonts' in window && { localFonts: true }),
        };
    }
    storageSize() {
        const { storageWidth: videoWidth, storageHeight: videoHeight } = this.host.state;
        return videoWidth > 0 && videoHeight > 0
            ? { storageWidth: videoWidth, storageHeight: videoHeight }
            : {};
    }
    // The canvas covers the displayed video, with a backing store of that size in device pixels.
    measure() {
        this.host.refresh();
        this.takeFrameSize();
    }
    // The frame is the picture, or the whole container when subtitles use the black bars
    takeFrameSize() {
        const state = this.host.state;
        const bars = this.settings.useBlackBars === true;
        this.width = bars ? state.boxWidth : state.width;
        this.height = bars ? state.boxHeight : state.height;
    }
    // The bars around the picture in frame pixels, added to the margins of the app
    layoutMargins() {
        const user = this.settings.margins ?? NO_MARGINS;
        const useMargins = this.settings.useMargins ?? false;
        if (this.settings.useBlackBars !== true)
            return { margins: user, useMargins };
        const { rect, box, boxWidth, boxHeight } = this.host.state;
        const scaleX = box.width > 0 ? boxWidth / box.width : 1;
        const scaleY = box.height > 0 ? boxHeight / box.height : 1;
        const margins = {
            top: user.top + Math.round(rect.y * scaleY),
            bottom: user.bottom + Math.max(0, Math.round((box.height - rect.y - rect.height) * scaleY)),
            left: user.left + Math.round(rect.x * scaleX),
            right: user.right + Math.max(0, Math.round((box.width - rect.x - rect.width) * scaleX)),
        };
        return { margins, useMargins: true };
    }
    placeCanvas() {
        const state = this.host.state;
        const { x, y, width, height } = this.settings.useBlackBars === true ? state.box : state.rect;
        for (const canvas of [this.canvas, this.bootstrapCanvas]) {
            if (!canvas)
                continue;
            const style = canvas.style;
            style.left = `${x}px`;
            style.top = `${y}px`;
            style.width = `${width}px`;
            style.height = `${height}px`;
        }
    }
    addCanvas() {
        const canvas = document.createElement('canvas');
        canvas.style.cssText = 'position:absolute;pointer-events:none;';
        this.host.container.append(canvas);
        return canvas;
    }
    // WebGPU takes about 100 ms to start cold, so WebGL2 draws the first frames on a canvas of its own
    wantsBootstrap(init) {
        const request = init.backend ?? 'auto';
        if (request !== 'auto' && request !== BackendType.WebGPU)
            return false;
        const lost = init.exclude ?? [];
        if (lost.includes(BackendType.WebGPU) || lost.includes(BackendType.WebGL2))
            return false;
        return 'gpu' in navigator && navigator.gpu !== undefined;
    }
    // Both canvases change in one frame, so there is no frame without subtitles
    async showCanvas(main, which) {
        this.selectBackend(this.restarts > 0 ? 'restart' : 'start');
        await new Promise((resolve) => requestAnimationFrame(resolve));
        // a restart has made new canvases since
        if (this.canvas !== main || !this.bootstrapCanvas)
            return;
        if (which === 'bootstrap') {
            this.canvas = this.bootstrapCanvas;
            this.bootstrapCanvas = null;
            main.remove();
        }
        else {
            this.dropBootstrap();
        }
    }
    dropBootstrap() {
        this.canvas.style.visibility = '';
        this.bootstrapCanvas?.remove();
        this.bootstrapCanvas = null;
    }
    removeCanvases() {
        this.canvas?.remove();
        this.bootstrapCanvas?.remove();
        this.bootstrapCanvas = null;
    }
    resized() {
        if (this.destroyed || this.failed || this.recovering)
            return;
        const { width, height } = this;
        this.takeFrameSize();
        this.placeCanvas();
        this.sendBars();
        this.sendInset();
        if (width !== this.width || height !== this.height)
            this.client.resize(this.width, this.height);
    }
    // The frame and the canvas change size, and the captions lay out over the new area
    barsChanged(on) {
        const { width, height } = this;
        this.takeFrameSize();
        this.placeCanvas();
        if (width !== this.width || height !== this.height)
            this.client.resize(this.width, this.height);
        this.captionRenderer?.setUseBlackBars(on);
    }
    // The inset of the app in CSS pixels, as pixels of the frame the worker draws
    insetFrame() {
        const inset = this.settings.bottomInset ?? 0;
        if (inset === 0)
            return 0;
        const { rect, box } = this.host.state;
        const shown = this.settings.useBlackBars === true ? box.height : rect.height;
        return shown > 0 ? (inset * this.height) / shown : 0;
    }
    // Sends the inset again when it or the size of the frame changed
    sendInset() {
        const pixels = this.insetFrame();
        if (pixels === this.sentInset)
            return;
        this.sentInset = pixels;
        void this.client.updateSettings({ renderer: { bottomInset: pixels } }).catch(() => { });
    }
    // Sends the margins again when the size of the bars changed
    sendBars() {
        if (this.settings.useBlackBars !== true)
            return;
        const { margins, useMargins } = this.layoutMargins();
        const key = `${margins.top} ${margins.bottom} ${margins.left} ${margins.right}`;
        if (key === this.sentBars)
            return;
        this.sentBars = key;
        void this.client.updateSettings({ renderer: { margins, useMargins } }).catch(() => { });
    }
    // What the app did not set comes from the host: the colors of the video. The language of the page
    // or of a native track is not used for ASS, since an explicit language turns off the script
    // header and the per-event detection.
    withHostDefaults() {
        const { colorMatrix } = this.host.state;
        const bars = this.settings.useBlackBars === true ? this.layoutMargins() : undefined;
        return {
            ...this.settings,
            ...bars,
            ...(this.settings.colorMatrix === undefined && colorMatrix && { colorMatrix }),
        };
    }
    hostColorChanged() {
        if (this.destroyed || this.failed || this.recovering)
            return;
        if (this.settings.colorMatrix !== undefined)
            return;
        void this.client
            .updateSettings({ colorMatrix: this.host.state.colorMatrix })
            .then(() => this.sendFrame())
            .catch(() => { });
    }
    // The video size became known after tracks were loaded, or changed with a new source.
    storageChanged() {
        if (this.destroyed || this.failed || this.recovering)
            return;
        const { storageWidth, storageHeight } = this.host.state;
        if (storageWidth > 0 && storageHeight > 0)
            this.client.setStorageSize(storageWidth, storageHeight);
    }
    selectBackend(reason) {
        const from = this.backend;
        const to = this.client.backend;
        // unknown while WebGPU starts, and then reported by `showCanvas`
        if (to === undefined || to === from)
            return;
        const why = this.client.skipped.length > 0 ? `${reason}: ${this.client.skipped.join('; ')}` : reason;
        this.backend = to;
        this.emitter.emit('backend-selected', { type: 'backend-selected', backend: to });
        this.emitter.emit('backendchange', { type: 'backendchange', from, to, reason: why });
    }
    // The tier lost its context and could not start again. A canvas keeps its context type, so the
    // next tier needs a new canvas and a new worker.
    backendLost(reason, permanent, backend) {
        if (this.destroyed || this.recovering)
            return;
        const request = this.options.backend ?? 'auto';
        // a named tier that does not work is an error, not a fall back to another tier
        if (permanent && request !== 'auto') {
            this.backend = undefined;
            this.fail();
            this.removeCanvases();
            const skipped = [`${request}: ${reason}`];
            const error = new AkemiSubError('not-supported', `no render backend works (${skipped[0]})`, {
                details: { request, skipped },
            });
            this.emitter.emit('error', { type: 'error', error });
            return;
        }
        // `this.backend` is still unknown when WebGPU is lost before the worker reported its tier
        if (!this.lostBackends.includes(backend))
            this.lostBackends.push(backend);
        void this.client.destroy(false);
        void this.recover(new AkemiSubError('worker-failed', reason));
    }
    // The worker died: report it, then start a new one and put everything back.
    recover(error) {
        if (this.destroyed)
            return Promise.resolve();
        this.recovering = this.restart(error).finally(() => {
            this.recovering = null;
        });
        return this.recovering;
    }
    async restart(error) {
        const lost = this.backend ?? 'canvas2d';
        this.backend = undefined;
        this.emitter.emit('error', { type: 'error', error });
        this.emitter.emit('backend-lost', {
            type: 'backend-lost',
            backend: lost,
            reason: error.message,
        });
        this.emitter.emit('backendchange', {
            type: 'backendchange',
            from: lost,
            to: undefined,
            reason: error.message,
        });
        this.removeCanvases();
        const now = performance.now();
        this.crashTimes = this.crashTimes.filter((t) => now - t < RESTART_WINDOW_MS);
        this.crashTimes.push(now);
        if (this.crashTimes.length > MAX_RESTARTS) {
            this.fail();
            const giveUp = new AkemiSubError('worker-failed', 'the subtitle worker keeps crashing, giving up');
            this.emitter.emit('error', { type: 'error', error: giveUp });
            return;
        }
        try {
            this.measure();
            await this.startClient();
            if (this.destroyed)
                return;
            if (this.shaper)
                await this.client.setShaper(...shaperMessage(this.shaper));
            for (const entry of this.tracks.values()) {
                if (entry.captions !== null)
                    continue;
                const loaded = await this.client.load(entry.data, {
                    ...(entry.language !== undefined && { language: entry.language }),
                    ...this.storageSize(),
                });
                entry.workerId = loaded.id;
            }
            const selected = this.selectedId === null ? undefined : this.tracks.get(this.selectedId);
            if (selected && selected.captions === null)
                await this.client.select(selected.workerId, this.frameTime());
            this.restarts++;
            this.selectBackend('restart');
            this.sendFrame();
        }
        catch (failure) {
            this.fail();
            this.emitter.emit('error', {
                type: 'error',
                error: failure instanceof AkemiSubError
                    ? failure
                    : new AkemiSubError('worker-failed', 'the subtitle worker could not restart', {
                        cause: failure,
                    }),
            });
        }
    }
    // ---- frames ----
    onTime(mediaMs, nextMs) {
        this.lastMediaMs = mediaMs;
        this.lastNextMs = nextMs;
        if (this.workerSelected)
            this.sendFrame();
    }
    frameTime() {
        return this.lastMediaMs + (this.settings.timeOffset ?? 0);
    }
    sendFrame() {
        if (this.destroyed || this.failed || this.recovering || !this.workerSelected)
            return;
        const retry = this.retrying;
        if (!retry)
            this.requested++;
        const next = this.lastNextMs === NO_NEXT_MS
            ? undefined
            : this.lastNextMs + (this.settings.timeOffset ?? 0);
        const seq = this.client.frame(this.frameTime(), next);
        if (retry)
            this.retrySeq = seq;
    }
    frameDone(frame) {
        if (frame.busy) {
            // a retry of a frame that was skipped already is not a second lost frame
            if (frame.seq !== this.retrySeq) {
                this.gpuBusy++;
                this.frameDropped();
            }
            // nothing else asks for a frame while the video is paused, so ask again soon
            clearTimeout(this.retryTimer);
            this.retryTimer = setTimeout(() => {
                this.retrying = true;
                this.refresh();
                this.retrying = false;
            }, GPU_BUSY_RETRY_MS);
            // nothing was rendered, so the render stats and events stay as they were
            return;
        }
        if (frame.helperCounts)
            this.helperCounts = frame.helperCounts;
        if (frame.changed)
            this.drawn++;
        else
            this.unchanged++;
        this.lastRenderMs = frame.renderMs;
        this.renderMsSum += frame.renderMs;
        this.presentMsSum += frame.presentMs;
        this.renderCount++;
        this.maxRenderMs = Math.max(this.maxRenderMs, frame.renderMs);
        this.activeEvents = frame.activeEvents;
        this.replayedEvents = frame.replayedEvents;
        this.cacheHits += frame.cacheHits;
        this.cacheMisses += frame.cacheMisses;
        this.rasterJobs += frame.rasterJobs - this.workerRasterJobs;
        this.workerRasterJobs = frame.rasterJobs;
        const emitter = this.emitter;
        if (emitter.has('render')) {
            emitter.emit('render', {
                type: 'render',
                timeMs: frame.timeMs,
                renderMs: frame.renderMs,
                changed: frame.changed,
                activeEvents: frame.activeEvents,
                replayedEvents: frame.replayedEvents,
            });
        }
        if (frame.cues) {
            for (const cue of frame.cues.exited)
                emitter.emit('cueexit', { type: 'cueexit', cue });
            for (const cue of frame.cues.entered)
                emitter.emit('cueenter', { type: 'cueenter', cue });
        }
        if (emitter.has('performancewarning'))
            this.checkSpeed(frame.renderMs);
    }
    checkSpeed(renderMs) {
        const limit = this.options.slowFrameMs ?? DEFAULT_SLOW_FRAME_MS;
        if (renderMs > limit) {
            this.fastRun = 0;
            if (!this.slow) {
                this.slow = true;
                this.emitter.emit('performancewarning', {
                    type: 'performancewarning',
                    kind: 'slow-frame',
                    renderMs,
                });
            }
        }
        else if (this.slow && ++this.fastRun >= FAST_FRAMES_TO_RECOVER) {
            this.slow = false;
            this.emitter.emit('performancewarning', { type: 'performancewarning', kind: 'recovered' });
        }
    }
    frameDropped() {
        this.dropped++;
        this.droppedUnreported++;
        const now = performance.now();
        if (now - this.lastDropReport < DROP_REPORT_MS)
            return;
        this.lastDropReport = now;
        const count = this.droppedUnreported;
        this.droppedUnreported = 0;
        this.emitter.emit('frame-dropped', {
            type: 'frame-dropped',
            dropped: count,
            total: this.dropped,
        });
        if (this.emitter.has('performancewarning')) {
            this.emitter.emit('performancewarning', {
                type: 'performancewarning',
                kind: 'frames-dropped',
                dropped: count,
            });
        }
    }
    // ---- events and listeners ----
    workerEvent(event) {
        const type = event['type'];
        const error = event['error'];
        const fixed = error && typeof error === 'object' && 'code' in error
            ? { ...event, error: toError(error) }
            : event;
        this.emitter.emit(type, fixed);
    }
    listeningChanged(type, listening) {
        if (type === 'cueenter' || type === 'cueexit') {
            const wants = this.emitter.has('cueenter') || this.emitter.has('cueexit');
            if (wants === this.wantsCues)
                return;
            this.wantsCues = wants;
            if (this.client && !this.recovering) {
                void this.client.updateSettings({ cues: wants }).catch(() => { });
            }
        }
        else if (type === 'stats') {
            clearInterval(this.statsTimer);
            this.statsTimer = undefined;
            if (listening) {
                this.statsTimer = setInterval(() => this.emitter.emit('stats', { type: 'stats', stats: this.stats() }), this.options.statsIntervalMs ?? DEFAULT_STATS_INTERVAL_MS);
            }
        }
    }
    // The worker asks for local fonts, which only the page can read.
    async answerCall(method, arg) {
        const query = window.queryLocalFonts;
        if (!query)
            throw new AkemiSubError('not-supported', 'Local Font Access is not available');
        const fonts = await query.call(window);
        if (method === 'queryLocalFonts') {
            return fonts.map(({ family, fullName, postscriptName }) => ({
                family,
                fullName,
                postscriptName,
            }));
        }
        const font = fonts.find((f) => f.postscriptName === arg);
        if (!font)
            throw new AkemiSubError('invalid-argument', `no local font ${String(arg)}`);
        return (await font.blob()).arrayBuffer();
    }
    // ---- helpers ----
    // Keeps font sources for a restart and returns the new files in the worker's shape.
    rememberFonts(sources, forWorker = false) {
        if (sources.lazyFonts) {
            this.lazyFonts = {
                ...this.lazyFonts,
                ...Object.fromEntries(Object.entries(sources.lazyFonts).map(([name, url]) => [name, absoluteUrl(url)])),
            };
        }
        if (sources.catalog !== undefined)
            this.catalogUrl = absoluteUrl(sources.catalog);
        const files = sources.fonts ?? [];
        this.fontFiles.push(...files);
        return forWorker ? toWorkerFonts(files) : [];
    }
    async fetchTrack(source) {
        const url = absoluteUrl(source.url);
        let response;
        try {
            response = await fetch(url, {
                ...(source.credentials !== undefined && { credentials: source.credentials }),
                ...(source.headers !== undefined && { headers: source.headers }),
                ...(source.signal !== undefined && { signal: source.signal }),
            });
        }
        catch (error) {
            if (source.signal?.aborted) {
                throw new AkemiSubError('aborted', 'the track download was aborted', { cause: error });
            }
            throw new AkemiSubError('track-load-failed', `${url}: ${String(error)}`, {
                cause: error,
                details: { url },
            });
        }
        if (!response.ok) {
            throw new AkemiSubError('track-load-failed', `${url}: HTTP ${response.status}`, {
                details: { url, status: response.status },
            });
        }
        const max = this.options.maxSubtitleBytes;
        const length = Number(response.headers.get('content-length'));
        if (max !== undefined && length > max) {
            throw new AkemiSubError('too-large', `${url} is ${length} bytes, over the limit of ${max}`, {
                details: { bytes: length, maxSubtitleBytes: max },
            });
        }
        return new Uint8Array(await response.arrayBuffer());
    }
    async ready() {
        this.assertAlive();
        if (this.recovering)
            await this.recovering;
        this.assertAlive();
    }
    assertAlive() {
        if (this.destroyed)
            throw new AkemiSubError('invalid-state', 'the engine is destroyed');
        if (this.failed) {
            throw new AkemiSubError('worker-failed', 'the subtitle worker failed and was not restarted');
        }
    }
    // After this every call rejects with `worker-failed`. destroy() still works.
    fail() {
        this.failed = true;
        for (const stop of this.hostListeners.splice(0))
            stop();
        void this.client?.destroy(false);
    }
}
/** Starts an engine. See `SubtitleEngine.create`. */
export function createSubtitleEngine(options) {
    return SubtitleEngine.create(options);
}
function checkLimit(name, value) {
    if (!Number.isInteger(value) || value < 0) {
        throw new AkemiSubError('invalid-argument', `${name} must be a non-negative integer`, {
            details: { [name]: value },
        });
    }
}
function toTrack(entry) {
    return { id: entry.id, type: entry.type, events: entry.events, language: entry.language };
}
function toBytes(data) {
    return data instanceof Uint8Array ? data : new Uint8Array(data);
}
function toWorkerFonts(files) {
    return files.map((file) => {
        if (typeof file === 'string' || file instanceof URL)
            return absoluteUrl(file);
        if (typeof file?.name !== 'string' || !file.data) {
            throw new AkemiSubError('invalid-argument', 'a font must be a URL or { name, data }');
        }
        const { data } = file;
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        return { name: file.name, data: bytes.slice().buffer };
    });
}
function shaperMessage(shaper) {
    if (shaper === null)
        return [null, undefined];
    const { module } = shaper;
    // a package name would resolve to a path on the page, so only URLs and paths are accepted
    if (!(module instanceof URL) && !(typeof module === 'string' && URL_LIKE.test(module))) {
        throw new AkemiSubError('invalid-argument', 'shaper.module must be a URL, not a package name', {
            details: { module: String(module) },
        });
    }
    const wasm = typeof shaper.wasm === 'string' || shaper.wasm instanceof URL
        ? absoluteUrl(shaper.wasm)
        : shaper.wasm;
    return [absoluteUrl(shaper.module), wasm === undefined ? undefined : { wasm }];
}
