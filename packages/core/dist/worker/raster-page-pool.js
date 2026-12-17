import { PortRasterWorker } from './raster-port.js';
import { WorkerRasterPool } from './raster-worker-pool.js';
export class PageRasterPool {
    size;
    askPage;
    tellPageToStop;
    kernels;
    onKernels;
    inner = null;
    workers = [];
    requested = false;
    inUse = false;
    awaitingPorts = false;
    // Replies the page still owes for requests made before a stop. Replies come in request order.
    staleReplies = 0;
    destroyed = false;
    constructor(size, request, stopWorkers, kernels, onKernels) {
        this.size = size;
        this.askPage = request;
        this.tellPageToStop = stopWorkers;
        this.kernels = kernels;
        this.onKernels = onKernels;
    }
    /** False until `start` is called and the page has sent the ports, and for good when it could not make the workers. */
    get started() {
        return this.inUse && this.inner !== null;
    }
    /** The page makes the workers, so asking for them does not hold this worker up. */
    warmWhenIdle = true;
    /** True once the page was asked for workers, until `stop`. */
    get warmed() {
        return this.requested;
    }
    get completed() {
        return this.inner?.completed ?? 0;
    }
    get drawn() {
        return this.inner?.drawn ?? 0;
    }
    /** Asks the page for the workers, once, and goes on without them. */
    warm() {
        if (this.requested || this.destroyed)
            return;
        this.requested = true;
        this.awaitingPorts = true;
        this.askPage(this.size);
    }
    /** Uses the workers once their ports arrive. Until then the caller makes every mask. */
    start() {
        if (this.destroyed)
            return;
        this.warm();
        this.inUse = true;
        this.inner?.start();
    }
    /** Ends the workers. A later `warm` asks the page for new ones. */
    stop() {
        this.inner?.destroy();
        this.inner = null;
        this.workers = [];
        this.inUse = false;
        if (!this.requested)
            return;
        if (this.awaitingPorts)
            this.staleReplies++;
        this.requested = false;
        this.awaitingPorts = false;
        this.tellPageToStop();
    }
    /** The page's answer: a port per worker, or none when it could not make them. */
    connect(ports) {
        const stale = this.staleReplies > 0;
        if (stale)
            this.staleReplies--;
        else
            this.awaitingPorts = false;
        if (stale || this.destroyed || this.inner !== null || ports.length === 0) {
            for (const port of ports)
                port.close();
            return;
        }
        this.workers = ports.map((port) => new PortRasterWorker(port));
        let next = 0;
        this.inner = new WorkerRasterPool(this.workers.length, () => this.workers[next++], this.kernels && { init: this.kernels, onReport: this.onKernels });
        if (this.inUse)
            this.inner.start();
        else
            this.inner.warm();
    }
    /** The page saw the worker with this index fail. */
    fail(index) {
        this.workers[index]?.fail();
    }
    run(worker, job) {
        if (this.inner === null)
            return Promise.reject(new Error('the raster workers are not ready'));
        return this.inner.run(worker, job);
    }
    request(worker, message, transfer) {
        if (this.inner === null)
            return Promise.reject(new Error('the raster workers are not ready'));
        return this.inner.request(worker, message, transfer);
    }
    destroy() {
        this.destroyed = true;
        this.inner?.destroy();
    }
}
