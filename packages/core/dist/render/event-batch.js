/** Ints per event: the box fields of `EventPlacement`, flags, the image count and microseconds. */
export const EVENT_INTS = 12;
/** Ints per image: offset, stride, width, height, x, y, color, mask id and size. */
export const IMAGE_INTS = 10;
export const EVENT_DRAWN = 1;
export const EVENT_NEEDS_MAIN = 2;
/** The drawing renderer's side: knows which masks the other side holds. */
export class EventSender {
    held = new Set();
    // images of the batch being packed whose bytes go with it
    copies = [];
    /** The other side dropped these masks. */
    forget(ids) {
        for (let i = 0; i < ids.length; i++)
            this.held.delete(ids[i]);
    }
    pack(drawn, count) {
        const { copies, held } = this;
        copies.length = 0;
        let imageCount = 0;
        let byteCount = 0;
        let maskCount = 0;
        let plan;
        for (let k = 0; k < count; k++) {
            const event = drawn[k];
            plan = event.images;
            for (let i = event.start; i < event.end; i++) {
                imageCount++;
                const id = plan.maskId[i];
                if (id !== 0) {
                    if (held.has(id))
                        continue;
                    held.add(id);
                    maskCount++;
                    copies.push(i);
                    continue;
                }
                copies.push(i);
                byteCount += EventSender.length(plan, i);
            }
        }
        const events = new Int32Array(count * EVENT_INTS);
        const images = new Int32Array(imageCount * IMAGE_INTS);
        const ids = new Int32Array(maskCount);
        const masks = [];
        const bytes = new Uint8Array(byteCount);
        let at = 0;
        let copy = 0;
        let used = 0;
        for (let k = 0; k < count; k++) {
            const event = drawn[k];
            events.set([
                event.eventIndex,
                event.layer,
                event.readOrder,
                event.top,
                event.left,
                event.width,
                event.height,
                event.detectCollisions,
                event.shiftDirection,
                (event.drawn ? EVENT_DRAWN : 0) | (event.needsMain ? EVENT_NEEDS_MAIN : 0),
                event.end - event.start,
                event.cost * 1000,
            ], k * EVENT_INTS);
            const from = event.images;
            for (let i = event.start; i < event.end; i++, at += IMAGE_INTS) {
                const id = from.maskId[i];
                let offset = from.offset[i];
                if (copies[copy] === i) {
                    copy++;
                    const length = EventSender.length(from, i);
                    const source = from.buffers[i];
                    // a kept mask starts at byte 0, one that lasts a frame at its offset
                    if (id !== 0) {
                        ids[masks.length] = id;
                        masks.push(source.slice(0, length));
                    }
                    else {
                        bytes.set(source.subarray(offset, offset + length), used);
                        offset = used;
                        used += length;
                    }
                }
                images[at] = offset;
                images[at + 1] = from.stride[i];
                images[at + 2] = from.width[i];
                images[at + 3] = from.height[i];
                images[at + 4] = from.dstX[i];
                images[at + 5] = from.dstY[i];
                images[at + 6] = from.color[i];
                images[at + 7] = id;
                images[at + 8] = from.maskW[i];
                images[at + 9] = from.maskH[i];
            }
        }
        return { events, images, ids, masks, bytes };
    }
    // The bytes an image's mask takes: the whole kept mask, or the rows the image shows.
    static length(plan, i) {
        const stride = plan.stride[i];
        if (plan.maskId[i] !== 0) {
            const whole = stride * plan.maskH[i];
            return Math.min(whole, plan.buffers[i].length);
        }
        const height = plan.height[i];
        return height > 0 ? (height - 1) * stride + plan.width[i] : 0;
    }
}
