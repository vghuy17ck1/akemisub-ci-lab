// What the subtitle layers need to know about a video, kept in one place: where the picture is,
// how many pixels cover it, the size of the video, and when it shows a new frame. Several
// consumers (the engine, a native cue fallback) can share one host.
import { TypedEmitter } from '../engine/typed-emitter.js';
import { AkemiSubError } from '../errors/akemisub-error.js';
import { DprWatcher } from './dpr-watcher.js';
import { FrameDriver, toMediaMs } from './frame-driver.js';
import { NativeCueHider } from './native-cue-hider.js';
import { choosePresentation, createPresentationFlags, overlayVisibleIn, PresentationWatcher, } from './presentation.js';
import { languageTagOf, primaryLanguage, showingLanguageTag } from './track-language.js';
import { createVideoRect, measureVideoRect } from './video-box.js';
import { colorSpaceOf, createHostColor, probeVideoColors, setHostColor, } from './video-color.js';
import { renderSize } from './video-rect.js';
const DEFAULT_MAX_RENDER_HEIGHT = 2160;
// events after which the video size or the picture rectangle may have changed
const SIZE_EVENTS = ['loadedmetadata', 'resize', 'emptied'];
// a new source has new colors, and its first frame is ready at loadeddata
const COLOR_EVENTS = ['loadeddata', 'emptied'];
const COLOR_RETRIES = 5;
const TRACK_EVENTS = ['change', 'addtrack', 'removetrack'];
function invalid(message, details) {
    return new AkemiSubError('invalid-argument', message, { details });
}
export class VideoHost {
    video;
    container;
    state;
    mutable;
    maxRenderHeight;
    emitter = new TypedEmitter();
    driver;
    size = { width: 1, height: 1 };
    before = createVideoRect();
    boxBefore = createVideoRect();
    boxSize = { width: 1, height: 1 };
    dpr = new DprWatcher(() => this.refresh());
    observer;
    onSizeEvent = () => this.refresh();
    cueHider;
    flags = createPresentationFlags();
    presentationWatcher;
    onPresentation = () => this.readPresentation();
    onColorEvent = () => {
        this.cancelColorRetry();
        this.colorTries = 0;
        this.readColor();
    };
    onColorRetry = () => {
        this.colorRetry = 0;
        this.readColor();
    };
    colorTries = 0;
    colorRetry = 0;
    onTracksEvent = () => {
        this.readLanguage();
        this.emitter.emit('tracks', this.state);
    };
    destroyed = false;
    constructor(options, container) {
        this.video = options.video;
        this.container = container;
        this.maxRenderHeight = options.maxRenderHeight ?? DEFAULT_MAX_RENDER_HEIGHT;
        this.mutable = {
            rect: createVideoRect(),
            width: 1,
            height: 1,
            box: createVideoRect(),
            boxWidth: 1,
            boxHeight: 1,
            devicePixelRatio: 1,
            storageWidth: 0,
            storageHeight: 0,
            presentation: 'inline',
            overlayVisible: true,
            color: createHostColor(),
            colorMatrix: null,
            language: undefined,
            languageTag: undefined,
        };
        this.state = this.mutable;
        this.cueHider = new NativeCueHider(options.video);
        this.presentationWatcher = new PresentationWatcher(options.video, container, this.onPresentation);
        this.driver = new FrameDriver(options.video, options.targetFps);
        this.observer = new ResizeObserver(() => this.refresh());
    }
    /** Throws `invalid-argument` for a bad option. Needs a browser. */
    static create(options) {
        const { video, maxRenderHeight, targetFps } = options;
        if (!(video instanceof HTMLVideoElement)) {
            throw invalid('video must be a video element', { video });
        }
        const container = options.container ?? video.parentElement;
        if (!container)
            throw invalid('a container, or a video with a parent, is required', {});
        if (maxRenderHeight !== undefined &&
            (!Number.isInteger(maxRenderHeight) || maxRenderHeight < 1)) {
            throw invalid('maxRenderHeight must be a positive integer', { maxRenderHeight });
        }
        if (targetFps !== undefined && !(targetFps > 0)) {
            throw invalid('targetFps must be a positive number', { targetFps });
        }
        const host = new VideoHost(options, container);
        host.refresh();
        host.observer.observe(container);
        host.observer.observe(video);
        for (const type of SIZE_EVENTS)
            video.addEventListener(type, host.onSizeEvent);
        host.dpr.start();
        host.presentationWatcher.start();
        host.readPresentation();
        for (const type of COLOR_EVENTS)
            video.addEventListener(type, host.onColorEvent);
        host.readColor();
        for (const type of TRACK_EVENTS)
            video.textTracks?.addEventListener(type, host.onTracksEvent);
        host.readLanguage();
        return host;
    }
    on(type, listener) {
        return this.emitter.on(type, listener);
    }
    /**
     * Calls `listener` with the media time in ms for each presented frame, and with the exact time
     * after a pause, a seek, a rate change or a new source. The clock starts with the first
     * listener. Returns a function that removes it.
     */
    onFrame(listener) {
        return this.driver.onFrame(listener);
    }
    /** Reports the current time to the frame listeners now. */
    requestFrame() {
        if (!this.destroyed)
            this.driver.requestNow();
    }
    /** The subtitle and caption tracks of the video, as the player has them now. */
    textTracks() {
        const found = [];
        for (const track of this.video.textTracks ?? []) {
            if (track.kind === 'subtitles' || track.kind === 'captions')
                found.push(track);
        }
        return found;
    }
    /**
     * Hides the browser's own cue rendering while the overlay is visible, and shows it where the
     * overlay is not (native fullscreen, PiP, AirPlay). Returns a function that gives the request
     * back. Used by `NativeCueSource`.
     */
    holdNativeCues() {
        return this.cueHider.hold();
    }
    /** Measures again. Emits `rect` or `storage` when something changed. */
    refresh() {
        if (this.destroyed)
            return;
        const s = this.mutable;
        const before = this.before;
        before.x = s.rect.x;
        before.y = s.rect.y;
        before.width = s.rect.width;
        before.height = s.rect.height;
        const boxBefore = this.boxBefore;
        boxBefore.width = s.box.width;
        boxBefore.height = s.box.height;
        const beforeBoxWidth = s.boxWidth;
        const beforeBoxHeight = s.boxHeight;
        const beforeWidth = s.width;
        const beforeHeight = s.height;
        const beforeRatio = s.devicePixelRatio;
        const ratio = window.devicePixelRatio || 1;
        measureVideoRect(s.rect, this.video, this.container);
        renderSize(this.size, s.rect.width, s.rect.height, ratio, this.maxRenderHeight);
        s.width = this.size.width;
        s.height = this.size.height;
        s.box.width = this.container.clientWidth;
        s.box.height = this.container.clientHeight;
        renderSize(this.boxSize, s.box.width, s.box.height, ratio, this.maxRenderHeight);
        s.boxWidth = this.boxSize.width;
        s.boxHeight = this.boxSize.height;
        s.devicePixelRatio = ratio;
        const { videoWidth, videoHeight } = this.video;
        const storageChanged = s.storageWidth !== videoWidth || s.storageHeight !== videoHeight;
        s.storageWidth = videoWidth;
        s.storageHeight = videoHeight;
        const moved = before.x !== s.rect.x ||
            before.y !== s.rect.y ||
            before.width !== s.rect.width ||
            before.height !== s.rect.height ||
            boxBefore.width !== s.box.width ||
            boxBefore.height !== s.box.height ||
            beforeBoxWidth !== s.boxWidth ||
            beforeBoxHeight !== s.boxHeight ||
            beforeWidth !== s.width ||
            beforeHeight !== s.height ||
            beforeRatio !== ratio;
        if (moved)
            this.emitter.emit('rect', this.state);
        if (storageChanged)
            this.emitter.emit('storage', this.state);
    }
    /**
     * Tells the host about a frame a WebCodecs player is about to draw: reports its time to the
     * frame listeners, and takes the video size and the colors from it. The frame is not closed or
     * kept, that stays the job of the caller.
     */
    presentVideoFrame(frame) {
        if (this.destroyed)
            return;
        const s = this.mutable;
        const width = frame.displayWidth;
        const height = frame.displayHeight;
        if (width !== s.storageWidth || height !== s.storageHeight) {
            s.storageWidth = width;
            s.storageHeight = height;
            this.emitter.emit('storage', this.state);
        }
        if (frame.colorSpace)
            this.setColors(frame.colorSpace);
        this.driver.reportMs(toMediaMs(frame.timestamp / 1e6));
    }
    /** Stops watching and drops the listeners. */
    destroy() {
        if (this.destroyed)
            return;
        this.destroyed = true;
        this.driver.destroy();
        this.observer.disconnect();
        this.dpr.stop();
        this.presentationWatcher.stop();
        this.cueHider.release();
        this.cancelColorRetry();
        for (const type of SIZE_EVENTS)
            this.video.removeEventListener(type, this.onSizeEvent);
        for (const type of COLOR_EVENTS)
            this.video.removeEventListener(type, this.onColorEvent);
        for (const type of TRACK_EVENTS) {
            this.video.textTracks?.removeEventListener(type, this.onTracksEvent);
        }
        this.emitter.clear();
    }
    readPresentation() {
        if (this.destroyed)
            return;
        const s = this.mutable;
        const presentation = choosePresentation(this.presentationWatcher.read(this.flags));
        if (presentation === s.presentation)
            return;
        s.presentation = presentation;
        s.overlayVisible = overlayVisibleIn(presentation);
        this.cueHider.setOverlayVisible(s.overlayVisible);
        this.emitter.emit('presentation', this.state);
    }
    cancelColorRetry() {
        if (this.colorRetry === 0)
            return;
        if (this.video.cancelVideoFrameCallback)
            this.video.cancelVideoFrameCallback(this.colorRetry);
        else
            cancelAnimationFrame(this.colorRetry);
        this.colorRetry = 0;
    }
    // The colors of the source, asked when its first frame is ready. A browser can refuse before the
    // first frame is painted, so a few frames later it asks again.
    readColor() {
        if (this.destroyed)
            return;
        const colors = probeVideoColors(this.video);
        this.setColors(colors);
        const loaded = this.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
        if (colors !== null || !loaded || this.colorTries >= COLOR_RETRIES)
            return;
        this.colorTries++;
        if (this.video.requestVideoFrameCallback) {
            this.colorRetry = this.video.requestVideoFrameCallback(this.onColorRetry);
        }
        else {
            this.colorRetry = requestAnimationFrame(this.onColorRetry);
        }
    }
    setColors(colors) {
        const s = this.mutable;
        if (!setHostColor(s.color, colors))
            return;
        s.colorMatrix = colorSpaceOf(colors);
        this.emitter.emit('color', this.state);
    }
    // The language of the showing text track, else the one of the page.
    readLanguage() {
        if (this.destroyed)
            return;
        const tracks = this.video.textTracks;
        const tag = (tracks ? showingLanguageTag(tracks) : undefined) ??
            languageTagOf(this.video.closest('[lang]')?.getAttribute('lang'));
        if (tag === this.mutable.languageTag)
            return;
        this.mutable.languageTag = tag;
        this.mutable.language = primaryLanguage(tag);
        this.emitter.emit('language', this.state);
    }
}
