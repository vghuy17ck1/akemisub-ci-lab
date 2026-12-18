// <akemisub-overlay>: shows subtitles over a video, either the one it wraps or the one named by
// `for`. The engine starts when the element and its video are in the page, and stops when they leave.
import { AkemiSubError, SubtitleEngine, } from '@akemisub/core';
import { changedOptionKeys, ENGINE_SETTING_KEYS, pickSettings, sameValue, } from '@akemisub/core/internal';
import { ATTRIBUTES, engineOptionsOf, TRACK_KEYS, valueOfAttribute, } from './element-config.js';
import { EVENT_PREFIX, REPORT_EVENTS, WATCHED_EVENTS, } from './element-events.js';
import { OVERLAY_CSS } from './overlay-styles.js';
import { coverVideo } from './placement.js';
// Without a DOM (server rendering) the class is still made, and is never used
const Base = (typeof HTMLElement === 'undefined' ? class {
} : HTMLElement);
export class AkemiSubOverlay extends Base {
    static observedAttributes = ['for', ...Object.keys(ATTRIBUTES)];
    layers;
    values = {};
    changed = new Set(['connect']);
    scheduled = false;
    queue = Promise.resolve();
    stopping = Promise.resolve();
    engine = null;
    engineVideo = null;
    loaded = null;
    explicitVideo = null;
    subscriptions = [];
    watchers = new Set();
    watching = new Map();
    sizeObserver = null;
    domObserver = null;
    onWindowResize = () => this.place();
    constructor() {
        super();
        const root = this.attachShadow({ mode: 'open' });
        const doc = this.ownerDocument;
        if ('adoptedStyleSheets' in root && typeof CSSStyleSheet.prototype.replaceSync === 'function') {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync(OVERLAY_CSS);
            root.adoptedStyleSheets = [sheet];
        }
        else {
            // only where constructed sheets are missing, and it needs `style-src 'unsafe-inline'`
            const style = doc.createElement('style');
            style.textContent = OVERLAY_CSS;
            root.append(style);
        }
        root.append(doc.createElement('slot'));
        this.layers = doc.createElement('div');
        this.layers.id = 'layers';
        this.layers.setAttribute('part', 'layers');
        root.append(this.layers);
    }
    // ---- attributes and properties ----
    /** Id of the video to cover. Without it, the first video inside the element is used. */
    get for() {
        return this.getAttribute('for');
    }
    set for(id) {
        if (id === null)
            this.removeAttribute('for');
        else
            this.setAttribute('for', id);
    }
    /** URL of the subtitle track. */
    get src() {
        return this.values.src;
    }
    set src(value) {
        this.put('src', value);
    }
    /** A live `TextTrack` from a player (hls.js, dash.js, native HLS). It wins over `src`. Property only. */
    get track() {
        return this.values.track;
    }
    set track(value) {
        this.put('track', value);
    }
    get type() {
        return this.values.type;
    }
    set type(value) {
        this.put('type', value);
    }
    get language() {
        return this.values.language;
    }
    set language(value) {
        this.put('language', value);
    }
    get backend() {
        return this.values.backend;
    }
    set backend(value) {
        this.put('backend', value);
    }
    get workerUrl() {
        return this.values.workerUrl;
    }
    set workerUrl(value) {
        this.put('workerUrl', value);
    }
    get timeOffset() {
        return this.values.timeOffset;
    }
    set timeOffset(value) {
        this.put('timeOffset', value);
    }
    get fontScale() {
        return this.values.fontScale;
    }
    set fontScale(value) {
        this.put('fontScale', value);
    }
    get defaultFamily() {
        return this.values.defaultFamily;
    }
    set defaultFamily(value) {
        this.put('defaultFamily', value);
    }
    /** Font files: URLs, or `{ name, data }` with bytes. Property only for bytes. */
    get fonts() {
        return this.values.fonts;
    }
    set fonts(value) {
        this.put('fonts', value);
    }
    get lazyFonts() {
        return this.values.lazyFonts;
    }
    set lazyFonts(value) {
        this.put('lazyFonts', value);
    }
    get catalog() {
        return this.values.catalog;
    }
    set catalog(value) {
        this.put('catalog', value);
    }
    get localFonts() {
        return this.values.localFonts;
    }
    set localFonts(value) {
        this.put('localFonts', value);
    }
    get nativeFallback() {
        return this.values.nativeFallback;
    }
    set nativeFallback(value) {
        this.put('nativeFallback', value);
    }
    get maxRenderHeight() {
        return this.values.maxRenderHeight;
    }
    set maxRenderHeight(value) {
        this.put('maxRenderHeight', value);
    }
    get targetFps() {
        return this.values.targetFps;
    }
    set targetFps(value) {
        this.put('targetFps', value);
    }
    get rasterWorkers() {
        return this.values.rasterWorkers;
    }
    set rasterWorkers(value) {
        this.put('rasterWorkers', value);
    }
    get userStyle() {
        return this.values.userStyle;
    }
    set userStyle(value) {
        this.put('userStyle', value);
    }
    /** Show subtitles in the black bars around the picture. Default false. */
    get useBlackBars() {
        return this.values.useBlackBars;
    }
    set useBlackBars(value) {
        this.put('useBlackBars', value);
    }
    /** CSS pixels kept free at the bottom of the picture for a control bar. Default 0. */
    get bottomInset() {
        return this.values.bottomInset;
    }
    set bottomInset(value) {
        this.put('bottomInset', value);
    }
    /** Every other engine option, such as `margins`, `cacheLimits` or `wasmKernels`. Property only. */
    get options() {
        return this.values.options;
    }
    set options(value) {
        const before = this.values.options;
        const keys = changedOptionKeys(before, value);
        // the same content in a new object changes nothing
        if (keys.length === 0 && (value !== undefined || before === undefined))
            return;
        for (const key of keys)
            this.changed.add(key);
        if (value === undefined)
            delete this.values.options;
        else
            this.values.options = value;
        this.schedule();
    }
    /** The engine while it runs, for calls the element has no property for. */
    get subtitleEngine() {
        return this.engine;
    }
    /**
     * Resolves once the engine that this element stopped last has ended its worker, and right away
     * when there is none. Wait for it after removing the element and before removing a player whose
     * stream is still attached.
     */
    get stopped() {
        return this.queue.then(() => this.stopping);
    }
    /** The video the element covers, or null. */
    get video() {
        return this.isConnected ? this.findVideo() : null;
    }
    /**
     * Covers this video, which `for` cannot name when it sits inside the shadow root of a player.
     * Like `for`, the element is placed over the video. null goes back to `for` or the child video.
     */
    set video(value) {
        if (value === this.explicitVideo)
            return;
        this.explicitVideo = value;
        this.toggleAttribute('data-covers', value !== null);
        this.changed.add('video');
        this.watchDom();
        this.watchWindow();
        this.schedule();
    }
    /** Measures the video again. Call it when the video moved without changing size. */
    refresh() {
        this.place();
        this.engine?.refresh();
    }
    // ---- custom element callbacks ----
    attributeChangedCallback(name, _before, after) {
        if (name === 'for') {
            this.changed.add('for');
            this.watchDom();
            this.watchWindow();
            this.schedule();
            return;
        }
        const key = ATTRIBUTES[name];
        this.put(key, valueOfAttribute(key, after));
    }
    connectedCallback() {
        this.changed.add('connect');
        this.watchDom();
        this.watchWindow();
        this.schedule();
    }
    disconnectedCallback() {
        this.domObserver?.disconnect();
        this.domObserver = null;
        this.watchWindow();
        this.schedule();
    }
    addEventListener(type, listener, options) {
        super.addEventListener(type, listener, options);
        this.watchEventName(type);
    }
    // ---- changes ----
    put(key, value) {
        const values = this.values;
        if (sameValue(values[key], value))
            return;
        if (value === undefined)
            delete values[key];
        else
            values[key] = value;
        this.changed.add(key);
        this.schedule();
    }
    // Changes made in one go are applied together, one after the other
    schedule() {
        if (this.scheduled)
            return;
        this.scheduled = true;
        this.queue = this.queue.then(() => this.run());
    }
    async run() {
        this.scheduled = false;
        const changed = [...this.changed];
        this.changed.clear();
        try {
            const video = this.isConnected ? this.findVideo() : null;
            if (video === null) {
                this.teardown();
                return;
            }
            if (this.engine === null || video !== this.engineVideo || this.needsNewEngine(changed)) {
                this.teardown();
                this.place(video);
                await this.start(video);
                return;
            }
            if (changed.some((key) => ENGINE_SETTING_KEYS.includes(key))) {
                await this.engine.setOptions(pickSettings(engineOptionsOf(this.values)));
            }
            if (changed.some((key) => TRACK_KEYS.includes(key)))
                await this.loadTrack(this.engine);
        }
        catch (error) {
            this.report(error);
        }
    }
    needsNewEngine(changed) {
        return changed.some((key) => {
            if (key === 'for' || key === 'connect' || TRACK_KEYS.includes(key))
                return false;
            if (!ENGINE_SETTING_KEYS.includes(key))
                return true;
            // a setting that was taken away goes back to its default only in a new engine
            return engineOptionsOf(this.values)[key] === undefined;
        });
    }
    async start(video) {
        const options = engineOptionsOf(this.values);
        const engine = await SubtitleEngine.create({ ...options, video, container: this.layers });
        this.engine = engine;
        this.engineVideo = video;
        for (const type of REPORT_EVENTS)
            this.subscribe(engine, type);
        for (const type of this.watchers)
            this.watchEvent(type);
        if (this.covers) {
            this.sizeObserver = new ResizeObserver(() => this.place());
            this.sizeObserver.observe(video);
        }
        await this.loadTrack(engine);
        this.dispatch('ready', { engine });
    }
    async loadTrack(engine) {
        const previous = this.loaded;
        const { src, track: live } = this.values;
        const type = this.values.type;
        const lang = this.values.language;
        if (src === undefined && live === undefined) {
            await engine.select(null);
            this.loaded = null;
        }
        else {
            const track = await engine.load({
                ...(live !== undefined ? { track: live } : { url: src }),
                ...(type !== undefined && { type }),
                ...(lang !== undefined && { lang }),
            });
            await engine.select(track);
            this.loaded = track;
        }
        if (previous !== null)
            await engine.unload(previous);
    }
    teardown() {
        for (const stop of this.subscriptions.splice(0))
            stop();
        for (const stop of this.watching.values())
            stop();
        this.watching.clear();
        this.sizeObserver?.disconnect();
        this.sizeObserver = null;
        if (this.engine)
            this.stopping = this.engine.destroy();
        this.engine = null;
        this.engineVideo = null;
        this.loaded = null;
    }
    // ---- the video ----
    // placed over a video that is somewhere else
    get covers() {
        return this.hasAttribute('for') || this.explicitVideo !== null;
    }
    findVideo() {
        if (this.explicitVideo !== null)
            return this.explicitVideo;
        const id = this.getAttribute('for');
        if (id === null)
            return this.querySelector('video');
        const root = this.getRootNode();
        const found = root.getElementById(id);
        return found instanceof HTMLVideoElement ? found : null;
    }
    // Finds a video that comes later, or a new one in place of the old
    watchDom() {
        this.domObserver?.disconnect();
        this.domObserver = null;
        if (!this.isConnected)
            return;
        const target = this.hasAttribute('for') ? this.getRootNode() : this;
        this.domObserver = new MutationObserver(() => {
            if (this.findVideo() !== this.engineVideo)
                this.schedule();
        });
        this.domObserver.observe(target, { childList: true, subtree: true });
    }
    // The window only matters to an element placed over a video elsewhere
    watchWindow() {
        const view = this.ownerDocument.defaultView;
        view?.removeEventListener('resize', this.onWindowResize);
        if (this.isConnected && this.covers) {
            view?.addEventListener('resize', this.onWindowResize);
        }
    }
    place(video = this.engineVideo) {
        if (video !== null && this.covers)
            coverVideo(this, video);
    }
    // ---- events ----
    subscribe(engine, type) {
        this.subscriptions.push(engine.on(type, (event) => this.dispatch(type, event)));
    }
    dispatch(type, detail) {
        this.dispatchEvent(new CustomEvent(EVENT_PREFIX + type, { detail, bubbles: true, composed: true }));
    }
    // Events that cost the engine work are listened to only once someone listens to the element.
    // They stay on until the engine stops, also after the listener is removed.
    watchEventName(name) {
        if (!name.startsWith(EVENT_PREFIX))
            return;
        const type = name.slice(EVENT_PREFIX.length);
        if (!WATCHED_EVENTS.includes(type))
            return;
        this.watchers.add(type);
        this.watchEvent(type);
    }
    watchEvent(type) {
        if (this.engine === null || this.watching.has(type))
            return;
        this.watching.set(type, this.engine.on(type, (event) => this.dispatch(type, event)));
    }
    report(error) {
        const reported = error instanceof AkemiSubError
            ? error
            : new AkemiSubError('internal', error instanceof Error ? error.message : String(error), {
                cause: error,
            });
        this.dispatch('error', { type: 'error', error: reported });
    }
}
