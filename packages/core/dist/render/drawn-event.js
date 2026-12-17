// Events drawn apart from their frame, by the event-only mode of a renderer.
import { EventPlacement } from '../layout/placement.js';
/** An event's box before collisions and its images, `images[start, end)`. */
export class DrawnEvent extends EventPlacement {
    start = 0;
    end = 0;
    /** False when the event has nothing to draw. */
    drawn = false;
    /** True when the drawing renderer lacked a font: the frame's renderer draws the event. */
    needsMain = false;
    /** Milliseconds the drawing renderer spent on it. */
    cost = 0;
    images;
    /** The kept masks of the images, for an event received from another renderer. */
    masks = [];
    constructor(images) {
        super();
        this.images = images;
    }
    /** Appends the images to a frame's list and gives `slot` the box. @frameLoop */
    copyTo(out, slot) {
        const from = this.images;
        for (let i = this.start; i < this.end; i++) {
            out.add(from.buffers[i], from.offset[i], from.stride[i], from.width[i], from.height[i], from.dstX[i], from.dstY[i], from.color[i], from.maskId[i], from.maskW[i], from.maskH[i], from.owners[i] ?? null);
        }
        slot.eventIndex = this.eventIndex;
        slot.layer = this.layer;
        slot.readOrder = this.readOrder;
        slot.top = this.top;
        slot.left = this.left;
        slot.width = this.width;
        slot.height = this.height;
        slot.detectCollisions = this.detectCollisions;
        slot.shiftDirection = this.shiftDirection;
        slot.shift = 0;
    }
}
