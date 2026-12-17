// Tells listeners the media time whenever the picture can change. Presented frames come from
// requestVideoFrameCallback when the browser has it, else from animation frames that moved on.
// Pause, seek, rate changes and a new source report the exact `currentTime`.
import { NextFramePredictor, NO_NEXT_MS } from './next-frame-predictor.js';
const VIDEO_EVENTS = ['seeked', 'pause', 'play', 'playing', 'ratechange', 'loadeddata', 'emptied'];
const MS_EPSILON = 1e-6;
const MAX_PERIOD_MS = 200;
/**
 * Whole milliseconds of a time in seconds, without losing a millisecond to float error.
 * @frameLoop
 */
export function toMediaMs(seconds) {
    // the epsilon: 1.005 s * 1000 is 1004.9999999999999, which would floor to 1004
    return Math.floor(seconds * 1000 + MS_EPSILON);
}
export class FrameDriver {
    video;
    listeners = [];
    minIntervalMs;
    handle = 0;
    running = false;
    lastMs = Number.NaN;
    predictor = new NextFramePredictor();
    onEvent = (event) => {
        // a new rate or source makes the period before it wrong
        if (event.type === 'ratechange' || event.type === 'loadeddata' || event.type === 'emptied') {
            this.predictor.reset();
        }
        this.requestNow();
    };
    // made once, so a frame callback allocates nothing
    onVideoFrame = (_now, metadata) => {
        if (!this.running)
            return;
        // A paused video is reported by its events at the exact time. A callback for a frame presented
        // before the pause arrives after that report and would put an older time back.
        if (this.video.paused !== true)
            this.presented(metadata.mediaTime);
        this.schedule();
    };
    onAnimationFrame = () => {
        if (!this.running)
            return;
        const ms = toMediaMs(this.video.currentTime);
        if (ms !== this.lastMs)
            this.paced(ms, NO_NEXT_MS);
        this.schedule();
    };
    /** `targetFps` limits the reports while playing, 0 or undefined reports every frame. */
    constructor(video, targetFps = 0) {
        this.video = video;
        this.minIntervalMs = targetFps > 0 ? 1000 / targetFps : 0;
    }
    /** Adds a listener, and starts the driver with the first one. Returns a function that removes it. */
    onFrame(listener) {
        this.listeners.push(listener);
        this.start();
        return () => {
            const at = this.listeners.indexOf(listener);
            if (at >= 0)
                this.listeners.splice(at, 1);
            if (this.listeners.length === 0)
                this.stop();
        };
    }
    /** Reports a time the caller knows, like the timestamp of a decoded frame. */
    reportMs(mediaMs) {
        this.predictor.seek();
        this.report(mediaMs, NO_NEXT_MS);
    }
    /** Reports the current time now, for a seek, a pause or a change the app made. */
    requestNow() {
        this.predictor.seek();
        this.report(toMediaMs(this.video.currentTime), NO_NEXT_MS);
    }
    /** Stops for good and drops the listeners. */
    destroy() {
        this.listeners.length = 0;
        this.stop();
    }
    start() {
        if (this.running)
            return;
        this.running = true;
        for (const type of VIDEO_EVENTS)
            this.video.addEventListener(type, this.onEvent);
        this.schedule();
    }
    stop() {
        if (!this.running)
            return;
        this.running = false;
        for (const type of VIDEO_EVENTS)
            this.video.removeEventListener(type, this.onEvent);
        if (this.video.cancelVideoFrameCallback)
            this.video.cancelVideoFrameCallback(this.handle);
        else
            cancelAnimationFrame(this.handle);
    }
    // The next time is only guessed while the frames keep a steady period.
    /** @frameLoop */
    presented(videoS) {
        const guess = this.predictor.next(videoS * 1000);
        const periodMs = this.predictor.periodMs;
        // a target rate skips frames, so the guessed one may not be the next report
        const skipped = this.minIntervalMs > 0 && periodMs < this.minIntervalMs;
        const next = guess !== NO_NEXT_MS && periodMs > 0 && periodMs < MAX_PERIOD_MS && !skipped
            ? toMediaMs(guess / 1000)
            : NO_NEXT_MS;
        this.paced(toMediaMs(videoS), next);
    }
    // A frame less than `minIntervalMs` after the last report waits for a later one. A jump back in
    // time is always reported.
    /** @frameLoop */
    paced(mediaMs, nextMs) {
        const since = mediaMs - this.lastMs;
        if (this.minIntervalMs > 0 && since >= 0 && since < this.minIntervalMs)
            return;
        this.report(mediaMs, nextMs);
    }
    /** @frameLoop */
    report(mediaMs, nextMs) {
        this.lastMs = mediaMs;
        const listeners = this.listeners;
        for (let i = 0; i < listeners.length; i++) {
            try {
                // frame-loop-ignore: the listener is the consumer of the frame
                listeners[i](mediaMs, nextMs);
            }
            catch (error) {
                // a listener that throws does not stop the others or the driver
                // frame-loop-ignore: only runs after an error
                queueMicrotask(() => {
                    throw error;
                });
            }
        }
    }
    /** @frameLoop */
    schedule() {
        const video = this.video;
        if (video.requestVideoFrameCallback) {
            // frame-loop-ignore: the browser's scheduler, with a callback made once
            this.handle = video.requestVideoFrameCallback(this.onVideoFrame);
            return;
        }
        // frame-loop-ignore: the browser's scheduler, with a callback made once
        this.handle = requestAnimationFrame(this.onAnimationFrame);
    }
}
