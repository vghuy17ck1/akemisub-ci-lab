// The Canvas2D tier: composites on the CPU and writes the changed rectangle with putImageData.
import { Canvas2dOutput } from './canvas2d-output.js';
import { BackendType } from './frame-payload.js';
export class Canvas2dDevice {
    backend = BackendType.Canvas2D;
    canvas;
    output;
    ctx;
    constructor(canvas) {
        this.canvas = canvas;
    }
    resize(width, height) {
        this.canvas.width = width;
        this.canvas.height = height;
        this.output = new Canvas2dOutput(width, height);
    }
    present(plan, matrix) {
        const ctx = this.context();
        if (!ctx || !this.output)
            return;
        this.output.present(ctx, plan, matrix);
    }
    clear() {
        this.context()?.clearRect(0, 0, this.canvas.width, this.canvas.height);
        // the next frame draws over a clear canvas
        this.output = new Canvas2dOutput(this.canvas.width, this.canvas.height);
    }
    // A 2D context does not get lost
    onLost() { }
    destroy() {
        this.output = undefined;
    }
    // Asked for once: Firefox throws when a worker asks an OffscreenCanvas for its context again.
    context() {
        this.ctx ??= this.canvas.getContext('2d');
        return this.ctx;
    }
}
