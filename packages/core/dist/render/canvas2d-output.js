// Canvas2D output: composites an image list and writes only the rectangle that changed.
import { IDENTITY_COLOR_MATRIX } from './color-matrix.js';
import { FrameCompositor } from './frame-compositor.js';
export class Canvas2dOutput {
    compositor;
    image;
    // the rectangle drawn last frame
    x0 = 0;
    y0 = 0;
    x1 = 0;
    y1 = 0;
    constructor(width, height) {
        this.compositor = new FrameCompositor(width, height);
        this.image = new ImageData(width, height);
    }
    /** Draws the list on a canvas of the frame's size, replacing the previous frame. */
    present(ctx, list, matrix = IDENTITY_COLOR_MATRIX) {
        const { width, height } = this.compositor;
        let nx0 = width;
        let ny0 = height;
        let nx1 = 0;
        let ny1 = 0;
        for (let i = 0; i < list.count; i++) {
            const x = list.dstX[i];
            const y = list.dstY[i];
            nx0 = Math.min(nx0, Math.max(0, x));
            ny0 = Math.min(ny0, Math.max(0, y));
            nx1 = Math.max(nx1, Math.min(width, x + list.width[i]));
            ny1 = Math.max(ny1, Math.min(height, y + list.height[i]));
        }
        if (nx1 < nx0 || ny1 < ny0) {
            nx0 = ny0 = nx1 = ny1 = 0;
        }
        // the old and the new rectangle
        const x0 = Math.min(this.x0, nx0);
        const y0 = Math.min(this.y0, ny0);
        const x1 = Math.max(this.x1, nx1);
        const y1 = Math.max(this.y1, ny1);
        this.x0 = nx0;
        this.y0 = ny0;
        this.x1 = nx1;
        this.y1 = ny1;
        if (x1 <= x0 || y1 <= y0)
            return;
        this.compositor.clearRect(x0, y0, x1 - x0, y1 - y0);
        this.compositor.blend(list, matrix);
        this.compositor.toStraight(this.image.data, x0, y0, x1 - x0, y1 - y0);
        ctx.putImageData(this.image, 0, 0, x0, y0, x1 - x0, y1 - y0);
    }
}
