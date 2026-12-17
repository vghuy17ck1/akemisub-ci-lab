// Keeps a tier going across a lost context or adapter: the same tier is made again on the canvas
// and the last plan is drawn again. The owner hears `onLost` only when that fails, and picks the
// next tier then.
import { BackendType } from './frame-payload.js';
/** How long a lost WebGL context may take to come back before the tier is given up. */
export const RESTORE_TIMEOUT_MS = 3000;
export class RecoveringDevice {
    backend;
    device;
    canvas;
    remake;
    restoreTimeoutMs;
    plan = null;
    matrix;
    width = 1;
    height = 1;
    recovering = false;
    closed = false;
    lostCallback;
    filterCallback;
    filters = false;
    constructor(canvas, device, remake, restoreTimeoutMs = RESTORE_TIMEOUT_MS) {
        this.canvas = canvas;
        this.device = device;
        this.backend = device.backend;
        this.remake = remake;
        this.restoreTimeoutMs = restoreTimeoutMs;
        this.watch(device);
    }
    get drawsOwners() {
        return this.device.drawsOwners === true;
    }
    /** The device that draws now. It is a new one after a recovery. */
    get current() {
        return this.device;
    }
    resize(width, height) {
        this.width = width;
        this.height = height;
        if (!this.recovering)
            this.device.resize(width, height);
    }
    // The plan stays until the next one, which is all a redraw after a loss needs
    present(plan, matrix) {
        this.plan = plan;
        this.matrix = matrix;
        if (!this.recovering)
            this.device.present(plan, matrix);
    }
    clear() {
        this.plan = null;
        if (!this.recovering)
            this.device.clear();
    }
    ready() {
        return !this.recovering && (this.device.ready?.() ?? true);
    }
    whenWarm() {
        return this.device.whenWarm?.() ?? Promise.resolve();
    }
    whenReady(limitMs) {
        // a recovering device has no frame to wait for, so the frame is skipped as before
        if (this.recovering)
            return Promise.resolve(false);
        return this.device.whenReady?.(limitMs) ?? Promise.resolve(true);
    }
    onLost(callback) {
        this.lostCallback = callback;
    }
    onFilterFailure(callback) {
        this.filterCallback = callback;
        this.device.onFilterFailure?.(callback);
    }
    prepareFilters() {
        this.filters = true;
        this.device.prepareFilters?.();
    }
    destroy() {
        this.closed = true;
        this.device.destroy();
    }
    watch(device) {
        device.onLost((reason, permanent) => {
            // the same shaders would fail again
            if (permanent)
                this.lostCallback?.(reason, true);
            else
                void this.recover(device, reason);
        });
        if (this.filterCallback)
            device.onFilterFailure?.(this.filterCallback);
        if (this.filters)
            device.prepareFilters?.();
    }
    async recover(lost, reason) {
        if (this.closed || this.recovering)
            return;
        this.recovering = true;
        try {
            // registered before anything is awaited, so a quick restore is not missed
            const restored = this.waitForRestore(lost);
            lost.destroy();
            await restored;
            const next = await this.remake();
            if (this.closed) {
                next.destroy();
                return;
            }
            next.resize(this.width, this.height);
            this.device = next;
            this.watch(next);
            if (this.plan)
                next.present(this.plan, this.matrix);
        }
        catch (error) {
            const why = error instanceof Error ? error.message : String(error);
            this.lostCallback?.(`${reason}, and the tier did not start again: ${why}`);
        }
        finally {
            this.recovering = false;
        }
    }
    // A WebGL context comes back on the same canvas. A WebGPU device is asked for anew.
    waitForRestore(lost) {
        if (lost.backend !== BackendType.WebGL1 && lost.backend !== BackendType.WebGL2) {
            return Promise.resolve();
        }
        return new Promise((resolve, reject) => {
            const onRestored = () => {
                clearTimeout(timer);
                resolve();
            };
            const timer = setTimeout(() => {
                this.canvas.removeEventListener('webglcontextrestored', onRestored);
                reject(new Error('the context was not restored'));
            }, this.restoreTimeoutMs);
            this.canvas.addEventListener('webglcontextrestored', onRestored, { once: true });
        });
    }
}
