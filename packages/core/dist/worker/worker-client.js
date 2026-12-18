// The main thread's end of the worker protocol: requests become promises, frames are requested by
// time, and a crashed worker is reported once.
import { AkemiSubError, isAkemiSubError, } from '../errors/akemisub-error.js';
import { isPackedFont } from './font-signature.js';
import { PROTOCOL_VERSION, } from './protocol.js';
import { parkWorker, routeWorker, takeParkedWorker } from './worker-park.js';
export function toError(data) {
    return new AkemiSubError(data.code, data.message, {
        ...(data.details !== undefined && { details: data.details }),
    });
}
export class WorkerClient {
    pending = new Map();
    worker;
    routed;
    // the `createWorker` function, or the default one: a parked worker goes to the same kind
    key;
    keep = true;
    options;
    nextRef = 1;
    nextSeq = 1;
    nextTrack = 1;
    closed = false;
    // after `destroy`, the worker gets this long to release its device before it is terminated
    static destroyTimeoutMs = 500;
    stopTimer;
    stopped;
    markStopped;
    rasterWorkers = [];
    fontWorkers = [];
    // one core stays for the page and one for the render worker
    static maxFontWorkers = Math.max(1, Math.min(3, (globalThis.navigator?.hardwareConcurrency ?? 1) - 2));
    /** The tier the worker draws with. Undefined while it starts beside a bootstrap canvas. */
    backend;
    /** Why each better tier was not used. */
    skipped = [];
    constructor(routed, key, options) {
        this.routed = routed;
        this.worker = routed.worker;
        this.key = key;
        this.options = options;
        routed.route.message = (data) => this.receive(data);
        routed.route.failed = (reason) => this.crash(reason);
    }
    /** Starts the worker and resolves when it is ready. Rejects when it cannot start. */
    static async start(options) {
        const make = options.createWorker ?? WorkerClient.defaultWorker;
        const routed = takeParkedWorker(make) ?? routeWorker(make());
        const worker = routed.worker;
        const client = new WorkerClient(routed, make, options);
        const canvas = options.createCanvas();
        const bootstrap = options.createBootstrapCanvas?.();
        const ready = new Promise((resolve, reject) => {
            client.pending.set(0, {
                resolve: (message) => {
                    if (message.type !== 'ready') {
                        resolve();
                    }
                    else if (message.version !== PROTOCOL_VERSION) {
                        reject(new AkemiSubError('invalid-state', 'the worker speaks another protocol version'));
                    }
                    else {
                        client.backend = message.backend;
                        client.skipped = message.skipped;
                        resolve();
                    }
                },
                reject,
            });
        });
        const fonts = options.fonts ?? [];
        const transfer = [canvas];
        if (bootstrap)
            transfer.push(bootstrap);
        // before the buffers of `fonts` are transferred
        const fontLanes = client.startFontWorkers(fonts);
        for (const font of fonts)
            if (typeof font !== 'string')
                transfer.push(font.data);
        for (const lane of fontLanes)
            transfer.push(lane.port);
        worker.postMessage({
            type: 'init',
            version: PROTOCOL_VERSION,
            canvas,
            ...(bootstrap && { bootstrapCanvas: bootstrap }),
            init: options.init,
            ...(fonts.length > 0 && { fonts }),
            ...(fontLanes.length > 0 && { fontLanes }),
        }, transfer);
        try {
            await ready;
        }
        catch (error) {
            client.close();
            throw error;
        }
        return client;
    }
    // The font workers get copies of the packed files of `fonts`, so the worker can still read them
    // itself. Each large file gets a worker of its own while there are some left.
    startFontWorkers(fonts) {
        const packed = [];
        fonts.forEach((font, id) => {
            if (typeof font !== 'string' && isPackedFont(font.data))
                packed.push({ id, data: font.data });
        });
        if (packed.length === 0)
            return [];
        packed.sort((a, b) => b.data.byteLength - a.data.byteLength);
        const large = packed.filter((f) => f.data.byteLength >= 512 * 1024).length;
        const count = Math.max(1, Math.min(large, WorkerClient.maxFontWorkers));
        const shares = Array.from({ length: count }, () => ({ files: [], bytes: 0 }));
        for (const file of packed) {
            const share = shares.reduce((least, s) => (s.bytes < least.bytes ? s : least));
            share.files.push(file);
            share.bytes += file.data.byteLength;
        }
        const lanes = [];
        for (const { files } of shares) {
            const port = this.makeFontWorker(files);
            // the worker reads the files that got no font worker
            if (port)
                lanes.push({ port, ids: files.map((f) => f.id) });
        }
        return lanes;
    }
    // Returns the worker's end of the channel between the two.
    makeFontWorker(fonts) {
        const make = this.options.createFontWorker;
        if (!make || this.closed)
            return undefined;
        if (this.fontWorkers.length >= WorkerClient.maxFontWorkers)
            return undefined;
        try {
            const fontWorker = make();
            this.fontWorkers.push(fontWorker);
            const failed = () => this.send({ type: 'font-worker-failed' });
            fontWorker.addEventListener('error', failed);
            fontWorker.addEventListener('messageerror', failed);
            const channel = new MessageChannel();
            const { kernels } = this.options.init;
            // no transfer of `fonts`: they are copied
            fontWorker.postMessage({ port: channel.port1, fonts, ...(kernels && { kernels }) }, [
                channel.port1,
            ]);
            return channel.port2;
        }
        catch (error) {
            this.options.onError?.(new AkemiSubError('worker-failed', 'the font worker could not be made', { cause: error }));
            return undefined;
        }
    }
    // The raster pool of the layout worker starts: make its workers. Each gets one end of a channel
    // and the layout worker the other, so the two talk directly. The page owns the workers and
    // tells the layout worker when one fails. Without the workers the layout worker makes the masks.
    serveRasterRequest(count) {
        if (this.closed)
            return;
        const { rasterWorkerUrl } = this.options.init;
        const make = this.options.createRasterWorker ?? (() => WorkerClient.defaultRasterWorker(rasterWorkerUrl));
        const made = [];
        const ports = [];
        try {
            for (let index = 0; index < count; index++) {
                const worker = make();
                made.push(worker);
                const channel = new MessageChannel();
                worker.postMessage({ type: 'connect', port: channel.port1 }, [channel.port1]);
                const failed = () => this.send({ type: 'raster-failed', index });
                worker.addEventListener('error', failed);
                worker.addEventListener('messageerror', failed);
                ports.push(channel.port2);
            }
        }
        catch (error) {
            for (const worker of made)
                worker.terminate();
            for (const port of ports)
                port.close();
            this.send({ type: 'raster-ports', ports: [] });
            this.options.onError?.(new AkemiSubError('worker-failed', 'the raster workers could not be made', {
                cause: error,
            }));
            return;
        }
        this.rasterWorkers.push(...made);
        this.send({ type: 'raster-ports', ports }, ports);
    }
    static defaultRasterWorker(url) {
        if (url !== undefined)
            return new Worker(url, { type: 'module' });
        return new Worker(new URL('./raster-worker.js', import.meta.url), { type: 'module' });
    }
    // The raster pool stopped: end the workers made so far.
    stopRasterWorkers() {
        for (const raster of this.rasterWorkers.splice(0))
            raster.terminate();
    }
    /** The font worker module beside this file. */
    static defaultFontWorker() {
        return new Worker(new URL('./font-worker.js', import.meta.url), { type: 'module' });
    }
    static defaultWorker() {
        return new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    }
    /** Parses a track in the worker. Rejects with `too-large` over a limit. Returns its id. */
    async load(data, extra = {}) {
        const id = this.nextTrack++;
        const reply = await this.request((ref) => ({ type: 'load', ref, id, data, ...extra }));
        return { id, events: reply.type === 'loaded' ? reply.events : 0 };
    }
    /** Shows a loaded track once its fonts and first frame are ready. The old frame stays until then. */
    async select(id, timeMs) {
        await this.request((ref) => ({ type: 'select', ref, id, timeMs }));
    }
    unload(id) {
        this.send({ type: 'unload', id });
    }
    /** Asks for the frame at `timeMs`. Returns its sequence number. */
    frame(timeMs, nextMs) {
        const seq = this.nextSeq++;
        this.send(nextMs === undefined
            ? { type: 'frame', seq, timeMs }
            : { type: 'frame', seq, timeMs, nextMs });
        return seq;
    }
    resize(width, height) {
        this.send({ type: 'resize', width, height });
    }
    /** Tells the worker the video size, for tracks loaded before it was known. */
    setStorageSize(width, height) {
        this.send({ type: 'storage', width, height });
    }
    /**
     * Adds fonts. Byte buffers are copied, so the caller keeps its own. Pass `owned` when the
     * buffers are copies made for this call: they are then transferred, with no second copy.
     */
    async addFonts(fonts, owned = false) {
        const transfer = [];
        if (owned)
            for (const font of fonts)
                if (typeof font !== 'string')
                    transfer.push(font.data);
        await this.request((ref) => ({ type: 'fonts', ref, fonts }), transfer);
    }
    /** See `ToWorker`: `module` exports `createHarfBuzzShaper`. null removes the shaper. */
    async setShaper(module, options) {
        await this.request((ref) => ({
            type: 'shaper',
            ref,
            module,
            ...(options !== undefined && { options }),
        }));
    }
    /** Changes settings. Rejects with `invalid-argument` for a bad value and changes nothing. */
    async updateSettings(update) {
        await this.request((ref) => ({ type: 'settings', ref, update }));
    }
    /**
     * Stops the worker. Open requests reject with `aborted`. The worker releases its device and
     * resets, and is then parked for the next client. Resolves once it is parked: after its 'destroyed'
     * reply, or after 500 ms, when it is parked as not ready. It is terminated when `keep` is false, or
     * when two workers are parked and none is ready.
     */
    destroy(keep = true) {
        if (this.stopped)
            return this.stopped;
        if (this.closed)
            return Promise.resolve();
        this.keep = keep;
        this.stopped = new Promise((resolve) => {
            this.markStopped = resolve;
        });
        this.send({ type: 'destroy' });
        this.close(undefined, true);
        return this.stopped;
    }
    request(make, transfer) {
        if (this.closed) {
            return Promise.reject(new AkemiSubError('aborted', 'the subtitle worker is closed'));
        }
        const ref = this.nextRef++;
        return new Promise((resolve, reject) => {
            this.pending.set(ref, { resolve, reject });
            this.send(make(ref), transfer);
        });
    }
    send(message, transfer) {
        if (!this.closed)
            this.worker.postMessage(message, transfer);
    }
    receive(message) {
        if (this.closed) {
            if (message.type === 'destroyed')
                this.finishStop(true);
            return;
        }
        switch (message.type) {
            case 'ready':
                this.settle(0, message);
                break;
            case 'backend':
                void this.takeBackend(message);
                break;
            case 'backend-lost':
                this.options.onBackendLost?.(message.reason, message.permanent === true, message.backend);
                break;
            case 'kernels':
                this.options.onKernels?.(message.report);
                break;
            case 'raster-request':
                this.serveRasterRequest(message.count);
                break;
            case 'raster-stop':
                this.stopRasterWorkers();
                break;
            case 'font-worker-request': {
                const port = this.makeFontWorker([]);
                this.send({ type: 'font-port', ...(port && { port }) }, port && [port]);
                break;
            }
            case 'loaded':
            case 'selected':
            case 'done':
                this.settle(message.ref, message);
                break;
            case 'frame':
                this.options.onFrame?.(message);
                break;
            case 'dropped':
                this.options.onDropped?.(message.seq);
                break;
            case 'call':
                void this.answer(message.ref, message.method, message.arg);
                break;
            case 'event':
                this.options.onEvent?.(message.event);
                break;
            case 'error':
                this.fail(message.ref, toError(message.error));
                break;
        }
    }
    async takeBackend(message) {
        this.backend = message.backend;
        this.skipped = message.skipped;
        await this.options.onBackend?.(message.canvas);
        this.send({ type: 'canvas-shown' });
    }
    async answer(ref, method, arg) {
        try {
            const handler = this.options.onCall;
            if (!handler)
                throw new AkemiSubError('not-supported', `${method} is not available`);
            const value = await handler(method, arg);
            this.send({ type: 'reply', ref, value }, value instanceof ArrayBuffer ? [value] : undefined);
        }
        catch (error) {
            this.send({ type: 'reply', ref, error: errorData(error) });
        }
    }
    settle(ref, message) {
        const pending = this.pending.get(ref);
        this.pending.delete(ref);
        pending?.resolve(message);
    }
    // A request fails with its error. Without a request (or before the worker is ready) the
    // failure goes to `onError`.
    fail(ref, error) {
        const pending = this.pending.get(ref ?? 0);
        if (ref === undefined && !pending) {
            this.options.onError?.(error);
            return;
        }
        this.pending.delete(ref ?? 0);
        pending?.reject(error);
    }
    crash(message) {
        if (this.closed)
            return;
        const error = new AkemiSubError('worker-failed', message);
        this.close(error);
        this.options.onCrash?.(error);
    }
    // `reset`: the worker answered `destroyed`, so it can take a new `init`. Without it the worker is
    // parked all the same and given out once it answers, as ending it can end the page on WebKit.
    finishStop(reset) {
        if (!this.markStopped)
            return;
        clearTimeout(this.stopTimer);
        if (!(this.keep && parkWorker(this.key, this.routed, reset)))
            this.worker.terminate();
        this.markStopped();
        this.markStopped = undefined;
    }
    // `release` keeps the worker running until it reports its device released, or the timeout ends
    close(reason, release = false) {
        this.closed = true;
        if (release)
            this.stopTimer = setTimeout(() => this.finishStop(false), WorkerClient.destroyTimeoutMs);
        else
            this.worker.terminate();
        for (const fontWorker of this.fontWorkers.splice(0))
            fontWorker.terminate();
        this.stopRasterWorkers();
        const error = reason ?? new AkemiSubError('aborted', 'the subtitle worker was closed');
        for (const pending of this.pending.values())
            pending.reject(error);
        this.pending.clear();
    }
}
function errorData(error) {
    if (isAkemiSubError(error))
        return { code: error.code, message: error.message };
    return { code: 'internal', message: error instanceof Error ? error.message : String(error) };
}
