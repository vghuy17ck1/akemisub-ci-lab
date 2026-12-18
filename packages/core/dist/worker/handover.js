import { BackendType } from '../render/frame-payload.js';
import { WebGl2Device } from '../render/gpu/webgl2-device.js';
import { RecoveringDevice } from '../render/recovering-device.js';
// How long a GPU may take to finish a frame
const FRAME_LIMIT_MS = 1000;
// The first WebGPU call blocks the thread and the GPU process for tens of ms, so it comes after the
// first frame is shown, or when no track has been selected for a while
const AFTER_FIRST_FRAME_MS = 50;
const IDLE_MS = 250;
/** The sink of the renderer while there are two devices. */
export class HandoverSink {
    front; // draws on the canvas the page shows
    coming = null; // draws the same on the canvas not shown yet
    plan = null;
    matrix;
    width = 1;
    height = 1;
    filterCallback;
    filters = false;
    /** Resolves with the first `present`. */
    firstFrame;
    firstDrawn;
    constructor(first) {
        this.front = first;
        this.firstFrame = new Promise((resolve) => {
            this.firstDrawn = resolve;
        });
    }
    get drawsOwners() {
        return this.front.drawsOwners === true;
    }
    /** True when there is a frame on the canvas. */
    get drawn() {
        return this.plan !== null;
    }
    resize(width, height) {
        this.width = width;
        this.height = height;
        this.front.resize(width, height);
        this.coming?.resize(width, height);
    }
    present(plan, matrix) {
        this.plan = plan;
        this.matrix = matrix;
        this.front.present(plan, matrix);
        this.coming?.present(plan, matrix);
        this.firstDrawn();
    }
    clear() {
        this.plan = null;
        this.front.clear();
        this.coming?.clear();
    }
    ready() {
        return this.front.ready?.() ?? true;
    }
    whenReady(limitMs) {
        return this.front.whenReady?.(limitMs) ?? Promise.resolve(true);
    }
    whenWarm() {
        return this.front.whenWarm?.() ?? Promise.resolve();
    }
    onFilterFailure(callback) {
        this.filterCallback = callback;
        this.front.onFilterFailure?.(callback);
    }
    prepareFilters() {
        this.filters = true;
        this.front.prepareFilters?.();
    }
    /** `device` draws the last frame and every one after it, beside the first device. */
    mirror(device) {
        this.coming = device;
        device.resize(this.width, this.height);
        if (this.plan)
            device.present(this.plan, this.matrix);
    }
    /** Drops the first device for the one `mirror` took. */
    switchOver() {
        const old = this.front;
        if (!this.coming)
            return;
        this.front = this.coming;
        this.coming = null;
        if (this.filterCallback)
            this.front.onFilterFailure?.(this.filterCallback);
        if (this.filters)
            this.front.prepareFilters?.();
        old.destroy();
    }
    destroy() {
        this.front.destroy();
        this.coming?.destroy();
    }
}
// A hidden page has no animation frames, and then shows nothing either
function nextFrame() {
    return new Promise((resolve) => {
        if (typeof requestAnimationFrame === 'function')
            requestAnimationFrame(resolve);
        else
            setTimeout(resolve, 16);
    });
}
export class Handover {
    sink;
    post;
    worker;
    waiting = false; // for the page to show the main canvas
    kept = false; // the first device is the tier
    stopped = false;
    lost;
    constructor(first, post) {
        this.post = post;
        this.sink = new HandoverSink(first);
        // a first device lost before it is the tier is only dropped
        first.onLost((reason, permanent = false) => {
            this.lost = { reason, permanent, backend: first.backend };
            if (this.kept)
                post({ type: 'backend-lost', reason, permanent, backend: first.backend });
        });
    }
    /** Null when the canvas takes no WebGL2, and the worker then waits for the main device. */
    static start(canvas, post) {
        try {
            const make = () => new WebGl2Device(canvas);
            const device = new RecoveringDevice(canvas, make(), () => Promise.resolve(make()));
            return new Handover(device, post);
        }
        catch {
            return null;
        }
    }
    /**
     * Starts the device with `load` and moves to it. When it does not start, `auto` stays with WebGL2
     * and a named WebGPU reports the error.
     */
    async finish(load, worker, auto) {
        this.worker = worker;
        await this.firstFrameShown(worker);
        if (this.stopped)
            return;
        let device;
        try {
            device = (await load()).device;
            if (this.stopped) {
                device.destroy();
                return;
            }
            await device.whenWarm?.();
        }
        catch (error) {
            this.keep(error, auto);
            return;
        }
        if (this.stopped) {
            device.destroy();
            return;
        }
        device.onLost((reason, permanent = false) => this.post({ type: 'backend-lost', reason, permanent, backend: device.backend }));
        const report = {
            type: 'backend',
            backend: device.backend,
            skipped: [],
            canvas: 'main',
        };
        await worker.between(() => {
            this.sink.mirror(device);
            if (this.sink.drawn)
                this.waiting = true;
            else
                this.switchOver();
        });
        if (this.waiting) {
            // the page may show the canvas once the GPU has the frame and the browser has taken it over
            await device.whenReady?.(FRAME_LIMIT_MS);
            await nextFrame();
            await nextFrame();
        }
        this.post(report);
    }
    /** The worker is closing: no device starts after this, and one that did is destroyed. */
    stop() {
        this.stopped = true;
    }
    /** The page shows the main canvas now. */
    shown() {
        if (!this.waiting)
            return;
        this.waiting = false;
        void this.worker?.between(() => this.switchOver());
    }
    async firstFrameShown(worker) {
        const idle = new Promise((resolve) => {
            setTimeout(() => void worker.between(() => { }).then(resolve), IDLE_MS);
        });
        await Promise.race([this.sink.firstFrame, idle]);
        await this.sink.whenReady(FRAME_LIMIT_MS);
        await new Promise((resolve) => setTimeout(resolve, AFTER_FIRST_FRAME_MS));
    }
    switchOver() {
        this.sink.switchOver();
        this.worker?.deviceChanged();
    }
    keep(error, auto) {
        const message = error instanceof Error ? error.message : String(error);
        if (!auto) {
            this.post({
                type: 'backend-lost',
                reason: message,
                permanent: true,
                backend: BackendType.WebGPU,
            });
            return;
        }
        this.kept = true;
        this.post({
            type: 'backend',
            backend: BackendType.WebGL2,
            skipped: [message],
            canvas: 'bootstrap',
        });
        // lost before it became the tier: the page has to know the tier to pass it over
        if (this.lost)
            this.post({ type: 'backend-lost', ...this.lost });
    }
}
