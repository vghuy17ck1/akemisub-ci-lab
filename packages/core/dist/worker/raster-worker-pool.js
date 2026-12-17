class Slot {
    waiting = new Map();
    dead = false;
    worker;
    constructor(worker) {
        this.worker = worker;
    }
}
/** Raster workers of one layout worker. A worker that fails is not used again. */
export class WorkerRasterPool {
    size;
    create;
    slots = [];
    destroyed = false;
    inUse = false;
    /** Jobs that came back with a result. */
    completed = 0;
    /** Event draws that came back from helpers. */
    drawn = 0;
    kernels;
    onKernels;
    /** Makes no worker until `warm` or `start`, because an idle worker holds about 5 MB. */
    constructor(size, create, kernels) {
        this.size = size;
        this.create = create;
        this.kernels = kernels?.init;
        this.onKernels = kernels?.onReport;
    }
    /** True from `start` until `stop`. */
    get started() {
        return this.inUse;
    }
    /** True while the workers exist, whether or not they are in use. */
    get warmed() {
        return this.slots.length > 0;
    }
    /** Makes the workers without using them, so a later `start` finds them loaded. */
    warm() {
        if (this.warmed || this.destroyed)
            return;
        for (let i = 0; i < this.size; i++) {
            const slot = new Slot(this.create());
            slot.worker.addEventListener('message', (event) => {
                const message = event.data;
                if (message.type === 'kernels') {
                    this.onKernels?.(message.report);
                    return;
                }
                const entry = slot.waiting.get(message.id);
                if (!entry)
                    return;
                slot.waiting.delete(message.id);
                if (message.type === 'error') {
                    entry.reject(new Error(message.message));
                    return;
                }
                if (message.type === 'result')
                    this.completed++;
                else if (message.type === 'drawn')
                    this.drawn++;
                entry.resolve(message);
            });
            const fail = () => WorkerRasterPool.kill(slot, 'the raster worker failed');
            slot.worker.addEventListener('error', fail);
            slot.worker.addEventListener('messageerror', fail);
            this.slots.push(slot);
            if (this.kernels) {
                slot.worker.postMessage({
                    type: 'init',
                    index: this.slots.length - 1,
                    kernels: this.kernels,
                });
            }
        }
    }
    start() {
        if (this.inUse || this.destroyed)
            return;
        this.warm();
        this.inUse = true;
    }
    run(worker, job) {
        return this.send(worker, job, WorkerRasterPool.glyphBuffers(job));
    }
    /** A message to a helper that draws events. */
    request(worker, message, transfer) {
        return this.send(worker, message, transfer);
    }
    send(worker, job, transfer) {
        const slot = this.slots[worker];
        if (!slot || slot.dead)
            return Promise.reject(new Error('the raster worker is not running'));
        return new Promise((resolve, reject) => {
            slot.waiting.set(job.id, { resolve, reject });
            try {
                slot.worker.postMessage(job, transfer);
            }
            catch (error) {
                slot.waiting.delete(job.id);
                WorkerRasterPool.kill(slot, 'the raster worker did not take the job');
                reject(error instanceof Error ? error : new Error(String(error)));
            }
        });
    }
    /** Ends the workers. A later `start` makes new ones. */
    stop() {
        for (const slot of this.slots)
            WorkerRasterPool.kill(slot, 'the raster pool stopped');
        this.slots.length = 0;
        this.inUse = false;
    }
    destroy() {
        this.destroyed = true;
        for (const slot of this.slots)
            WorkerRasterPool.kill(slot, 'the raster pool was destroyed');
    }
    // Glyph pixels and lines are copies made for the job, so they move to the worker instead of
    // being cloned.
    static glyphBuffers(job) {
        const buffers = [];
        for (const g of job.glyphs) {
            if (g.pixels)
                buffers.push(g.pixels.buffer);
            const o = g.outline;
            if (o) {
                buffers.push(o.x0.buffer, o.y0.buffer, o.segments0.buffer, o.x1.buffer, o.y1.buffer, o.segments1.buffer, o.matrix.buffer);
            }
            const lines = g.lines;
            if (!lines)
                continue;
            if (lines.kind === 'packed') {
                buffers.push(lines.buffer);
            }
            else {
                buffers.push(lines.c.buffer, lines.v.buffer);
            }
        }
        return buffers;
    }
    static kill(slot, reason) {
        slot.dead = true;
        slot.worker.terminate();
        for (const entry of slot.waiting.values())
            entry.reject(new Error(reason));
        slot.waiting.clear();
    }
}
