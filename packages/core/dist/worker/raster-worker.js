// Entry of a raster worker: scan converts glyph lines and builds composite masks for the layout
// worker, and draws whole events when it asks. Only the latter holds fonts and caches.
import { KernelHost } from '../kernels/kernel-host.js';
import { RasterJobRunner, } from '../raster/raster-job.js';
const scope = globalThis;
// Where results go: the worker's own channel, or the port the page connected
let out = scope;
const runner = new RasterJobRunner();
// Jobs wait for the kernels when the layout worker asked for them, so they never run half way
let loading = null;
// Loaded on the first event message, so a worker that only rasterizes stays small
let helper = null;
// event messages run one at a time, in order
let helperQueue = Promise.resolve();
// not made inside `runEvents`: a closure there would keep its first message, with the whole script
function helperKernels() {
    return runner.kernels?.handle ?? null;
}
function report(id, error) {
    const message = error instanceof Error ? error.message : String(error);
    out.postMessage({ type: 'error', id, message }, []);
}
function runEvents(message) {
    helperQueue = helperQueue.then(async () => {
        try {
            await loading;
            helper ??= import('./event-helper.js').then((m) => new m.EventHelper(helperKernels));
            const [reply, transfer] = await (await helper).handle(message);
            out.postMessage(reply, transfer);
        }
        catch (error) {
            report(message.id, error);
        }
    });
}
function runJob(message) {
    try {
        const { result, transfer } = runner.run(message);
        out.postMessage(result, transfer);
    }
    catch (error) {
        report(message.id, error);
    }
}
function handle(message) {
    if (message.type === 'connect') {
        const port = message.port;
        out = port;
        port.addEventListener('message', (event) => handle(event.data));
        port.start();
    }
    else if (message.type === 'destroy') {
        scope.close();
    }
    else if (message.type === 'init') {
        loading = KernelHost.load('raster', message.index, message.kernels).then((host) => {
            runner.kernels = host;
            loading = null;
            out.postMessage({ type: 'kernels', report: host.report }, []);
        });
    }
    else if (message.type !== 'job') {
        runEvents(message);
    }
    else if (loading) {
        void loading.then(() => runJob(message));
    }
    else {
        runJob(message);
    }
}
scope.addEventListener('message', (event) => handle(event.data));
