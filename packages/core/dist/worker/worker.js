// Own module so hosts can load it with `new URL('./worker/worker.js', import.meta.url)`.
import { KernelHost } from '../kernels/kernel-host.js';
import { createRenderDevice } from '../render/create-render-device.js';
import { BackendType } from '../render/frame-payload.js';
import { FontUnpacker } from './font-unpacker.js';
import { Handover } from './handover.js';
import { PROTOCOL_VERSION } from './protocol.js';
import { PageRasterPool } from './raster-page-pool.js';
import { WorkerRasterPool } from './raster-worker-pool.js';
import { errorData, SubtitleWorker } from './subtitle-worker.js';
const scope = globalThis;
const post = (message) => scope.postMessage(message);
let worker;
let device;
let handover = null;
// messages that arrive while the fonts and catalog of `init` are still loading
const waiting = [];
let starting = false;
// the page asked to stop while the worker was still starting
let destroying = false;
// After `destroy` the worker waits for a new `init` and drops everything else the page sends.
let idle = false;
// Changes at each reset, so a start that was still running when the page destroyed it ends quietly.
let generation = 0;
// Set when the page makes the raster workers, to take their ports and failures
let pagePool = null;
const makeFontUnpacker = () => new FontUnpacker(() => post({ type: 'font-worker-request' }));
let fontUnpacker = makeFontUnpacker();
// Nested workers are optional: when the browser refuses one, the layout worker makes every mask.
function startRasterPool(count, url, kernels, fromPage) {
    if (count <= 0)
        return null;
    const onKernels = (report) => post({ type: 'kernels', report });
    if (fromPage) {
        pagePool = new PageRasterPool(count, (wanted) => post({ type: 'raster-request', count: wanted }), () => post({ type: 'raster-stop' }), kernels, onKernels);
        return pagePool;
    }
    try {
        return new WorkerRasterPool(count, () => new Worker(url ?? new URL('./raster-worker.js', import.meta.url), {
            type: 'module',
        }), kernels && { init: kernels, onReport: onKernels });
    }
    catch {
        return null;
    }
}
async function start(message) {
    starting = true;
    const mine = generation;
    try {
        if (message.version !== PROTOCOL_VERSION) {
            post({
                type: 'error',
                error: {
                    code: 'invalid-state',
                    message: `worker speaks protocol ${PROTOCOL_VERSION}, the page sent ${message.version}`,
                },
            });
            return;
        }
        // compiled once here, and once in each raster worker, while the device and the fonts load
        const kernelsLoading = message.init.kernels
            ? KernelHost.load('layout', 0, message.init.kernels).then((host) => {
                post({ type: 'kernels', report: host.report });
                return host;
            })
            : Promise.resolve(null);
        const request = message.init.backend ?? 'auto';
        handover = message.bootstrapCanvas ? Handover.start(message.bootstrapCanvas, post) : null;
        device = handover?.sink;
        const loadDevice = () => createRenderDevice(message.canvas, handover ? BackendType.WebGPU : request, {
            ...(message.init.exclude && { exclude: message.init.exclude }),
        });
        // with a handover the device starts after the first frame
        const deviceLoading = handover
            ? undefined
            : loadDevice().then((choice) => {
                if (mine !== generation) {
                    choice.device.destroy();
                    return choice;
                }
                device = choice.device;
                choice.device.onLost((reason, permanent) => post({
                    type: 'backend-lost',
                    reason,
                    backend: choice.device.backend,
                    ...(permanent && { permanent }),
                }));
                return choice;
            });
        let fonts = message.fonts && Promise.resolve(message.fonts);
        if (message.fontLanes) {
            fonts = fontUnpacker.initFonts(message.fontLanes, message.fonts ?? []);
        }
        // the fonts of `init` load while the browser makes the device
        worker = await SubtitleWorker.create(message.init, handover?.sink ?? deviceLoading.then((choice) => choice.device), post, startRasterPool(message.init.rasterWorkers ?? 0, message.init.rasterWorkerUrl, message.init.kernels, message.init.rasterFromPage === true), kernelsLoading, fonts, (data) => fontUnpacker.unpack(data));
        const choice = await deviceLoading;
        if (mine !== generation)
            return;
        if (destroying)
            return finishDestroy();
        post({
            type: 'ready',
            version: PROTOCOL_VERSION,
            ...(choice && { backend: choice.device.backend }),
            skipped: choice?.skipped ?? [],
        });
        for (const queued of waiting.splice(0))
            worker.handle(queued);
        worker.warmUp();
        void handover?.finish(loadDevice, worker, request === 'auto');
    }
    catch (error) {
        if (mine !== generation)
            return;
        device?.destroy();
        device = undefined;
        if (destroying)
            return finishDestroy();
        post({ type: 'error', error: errorData(error) });
    }
    finally {
        if (mine === generation)
            starting = false;
    }
}
// Releases the device and forgets the track, so a new `init` can follow. The worker stays alive:
// the page parks it, and terminates one that does not get here.
function finishDestroy() {
    worker?.handle({ type: 'destroy' });
    handover?.stop();
    device?.destroy();
    generation++;
    worker = undefined;
    device = undefined;
    handover = null;
    pagePool = null;
    waiting.length = 0;
    starting = false;
    destroying = false;
    fontUnpacker.fail();
    fontUnpacker = makeFontUnpacker();
    idle = true;
    post({ type: 'destroyed' });
}
scope.addEventListener('message', (event) => {
    const message = event.data;
    if (idle && message.type !== 'init')
        return;
    if (message.type === 'init') {
        if (worker || starting)
            post({
                type: 'error',
                error: { code: 'invalid-state', message: 'the worker is already initialized' },
            });
        else {
            idle = false;
            void start(message);
        }
    }
    else if (message.type === 'canvas-shown') {
        handover?.shown();
    }
    else if (message.type === 'font-port') {
        fontUnpacker.connect(message.port);
    }
    else if (message.type === 'font-worker-failed') {
        fontUnpacker.fail();
    }
    else if (message.type === 'raster-ports') {
        pagePool?.connect(message.ports);
    }
    else if (message.type === 'raster-failed') {
        pagePool?.fail(message.index);
    }
    else if (message.type === 'destroy') {
        destroying = true;
        // a worker that is still starting finishes this after its next await
        if (worker || !starting)
            finishDestroy();
    }
    else if (worker) {
        worker.handle(message);
    }
    else
        waiting.push(message);
});
