// The masks of events drawn elsewhere, held by the frame's renderer under ids of its own.
import { CompositeEntry } from '../raster/composite-cache.js';
import { DrawnEvent } from './drawn-event.js';
import { EVENT_DRAWN, EVENT_INTS, EVENT_NEEDS_MAIN, IMAGE_INTS, } from './event-batch.js';
import { FramePlan } from './frame-plan.js';
const DEFAULT_BYTES = 64 * 1024 * 1024;
export class RemoteMask {
    /** The id plans carry, from the counter of this thread's own masks. */
    id = CompositeEntry.newMaskId();
    evicted = false;
    lastUse = 0;
    // neighbours in the store's list, oldest use first
    older = null;
    newer = null;
    store;
    sender;
    senderId;
    bytes;
    constructor(store, sender, senderId, bytes) {
        this.store = store;
        this.sender = sender;
        this.senderId = senderId;
        this.bytes = bytes;
    }
    /** Keeps the mask for another frame. @frameLoop */
    touch() {
        if (this.lastUse === this.store.frame)
            return;
        this.lastUse = this.store.frame;
        this.store.moveToNewest(this);
    }
}
// one drawing renderer
class Sender {
    masks = new Map();
    // ids of masks dropped since the last `takeDropped`
    dropped = new Int32Array(64);
    droppedCount = 0;
    images = new FramePlan();
    events = [];
}
export class RemoteMasks {
    frame = 1;
    totalBytes = 0;
    maxBytes;
    oldest = null;
    newest = null;
    senders = [];
    constructor(maxBytes = DEFAULT_BYTES) {
        this.maxBytes = maxBytes;
    }
    /** The events of a batch. They hold until the next batch of the same sender. @frameLoop */
    receive(index, batch) {
        const sender = this.sender(index);
        const { events, images, ids, masks, bytes } = batch;
        for (let m = 0; m < masks.length; m++) {
            const senderId = ids[m];
            const own = masks[m];
            // frame-loop-ignore: one per mask that arrives, like the message that carries it
            const mask = new RemoteMask(this, index, senderId, own);
            sender.masks.set(senderId, mask);
            this.totalBytes += own.length;
            mask.touch();
        }
        const plan = sender.images;
        plan.clear();
        let at = 0;
        const count = events.length / EVENT_INTS;
        for (let k = 0; k < count; k++) {
            // frame-loop-ignore: grows to the most events of a batch
            if (k === sender.events.length)
                sender.events.push(new DrawnEvent(plan));
            const event = sender.events[k];
            const e = k * EVENT_INTS;
            event.eventIndex = events[e];
            event.layer = events[e + 1];
            event.readOrder = events[e + 2];
            event.top = events[e + 3];
            event.left = events[e + 4];
            event.width = events[e + 5];
            event.height = events[e + 6];
            event.detectCollisions = events[e + 7];
            event.shiftDirection = events[e + 8];
            event.drawn = (events[e + 9] & EVENT_DRAWN) !== 0;
            event.needsMain = (events[e + 9] & EVENT_NEEDS_MAIN) !== 0;
            let kept = 0;
            event.start = plan.count;
            const n = events[e + 10];
            event.cost = events[e + 11] / 1000;
            for (let i = 0; i < n; i++, at += IMAGE_INTS) {
                const senderId = images[at + 7];
                let buffer = bytes;
                let id = 0;
                if (senderId !== 0) {
                    const mask = sender.masks.get(senderId);
                    // frame-loop-ignore: only for a batch that is broken
                    if (!mask)
                        throw new Error(`mask ${senderId} of sender ${index} was never sent`);
                    mask.touch();
                    event.masks[kept++] = mask;
                    buffer = mask.bytes;
                    id = mask.id;
                }
                plan.add(buffer, images[at], images[at + 1], images[at + 2], images[at + 3], images[at + 4], images[at + 5], images[at + 6] >>> 0, id, images[at + 8], images[at + 9]);
            }
            event.end = plan.count;
            if (event.masks.length > kept)
                event.masks.length = kept;
        }
        return sender.events;
    }
    /** Call after the frame is built: drops the masks unused longest while over the limit. @frameLoop */
    endFrame() {
        let mask = this.oldest;
        // masks of the frame just built stay
        while (mask && this.totalBytes > this.maxBytes && mask.lastUse < this.frame) {
            const next = mask.newer;
            this.drop(mask);
            mask = next;
        }
        this.frame++;
    }
    /** @internal @frameLoop */
    moveToNewest(mask) {
        if (this.newest === mask)
            return;
        this.unlink(mask);
        mask.older = this.newest;
        if (this.newest)
            this.newest.newer = mask;
        else
            this.oldest = mask;
        this.newest = mask;
    }
    /** @frameLoop */
    unlink(mask) {
        const { older, newer } = mask;
        if (older)
            older.newer = newer;
        else if (this.oldest === mask)
            this.oldest = newer;
        if (newer)
            newer.older = older;
        else if (this.newest === mask)
            this.newest = older;
        mask.older = null;
        mask.newer = null;
    }
    /** @frameLoop */
    drop(mask) {
        const sender = this.sender(mask.sender);
        sender.masks.delete(mask.senderId);
        if (sender.droppedCount === sender.dropped.length) {
            // frame-loop-ignore: grows to the most masks dropped between two calls
            const wider = new Int32Array(2 * sender.droppedCount);
            wider.set(sender.dropped);
            sender.dropped = wider;
        }
        sender.dropped[sender.droppedCount++] = mask.senderId;
        mask.evicted = true;
        this.totalBytes -= mask.bytes.length;
        this.unlink(mask);
    }
    /** The ids of a sender that were dropped, to tell it with its next call. @frameLoop */
    takeDropped(index) {
        const sender = this.sender(index);
        // frame-loop-ignore: goes with a message
        const out = sender.dropped.slice(0, sender.droppedCount);
        sender.droppedCount = 0;
        return out;
    }
    /** @frameLoop */
    sender(index) {
        let sender = this.senders[index];
        if (!sender) {
            // frame-loop-ignore: one for each drawing renderer
            sender = new Sender();
            this.senders[index] = sender;
        }
        return sender;
    }
}
