// While no time dependent tag of an event is in progress, it renders the same image list on every
// frame at one frame size. The list is kept and replayed instead of laying the event out again.
import { TAG_FADE, TAG_K, TAG_KF, TAG_KO, TAG_KT, TAG_MOVE, TAG_T } from '../ass/tags/index.js';
import { EFF_NONE } from '../ass/tags/tokenizer.js';
import { CompositeEntry } from '../raster/composite-cache.js';
import { OwnMaskStore } from './own-masks.js';
// events off the screen are kept below this many, to be ready when they are shown again
const MAX_KEPT = 256;
// bytes of masks that kept events made themselves, such as vector clips
const OWN_MASK_BYTES = 32 * 1024 * 1024;
/** The images and box of one event, from one time until another. */
class ReuseRecord {
    store;
    // buffers of masks the event made itself, given back on release
    own = [];
    from = 0;
    until = 0;
    valid = false;
    count = 0;
    buffers = [];
    owners = [];
    offset = new Int32Array(8);
    stride = new Int32Array(8);
    width = new Int32Array(8);
    height = new Int32Array(8);
    dstX = new Int32Array(8);
    dstY = new Int32Array(8);
    color = new Uint32Array(8);
    maskId = new Int32Array(8);
    maskW = new Int32Array(8);
    maskH = new Int32Array(8);
    entries = [];
    // the masks of an event drawn by another renderer
    remote = [];
    layer = 0;
    readOrder = 0;
    top = 0;
    left = 0;
    boxWidth = 0;
    boxHeight = 0;
    detectCollisions = 0;
    shiftDirection = 0;
    constructor(store) {
        this.store = store;
    }
    /** @frameLoop */
    hasEvicted() {
        for (let i = 0; i < this.entries.length; i++) {
            if (this.entries[i].evicted)
                return true;
        }
        for (let i = 0; i < this.remote.length; i++) {
            if (this.remote[i].evicted)
                return true;
        }
        return false;
    }
    /** @frameLoop */
    release() {
        this.entries.length = 0;
        this.remote.length = 0;
        this.buffers.length = 0;
        this.owners.length = 0;
        for (let i = 0; i < this.own.length; i++)
            this.store.give(this.own[i]);
        this.own.length = 0;
        this.count = 0;
        this.valid = false;
    }
    fit(n) {
        if (n <= this.offset.length)
            return;
        this.offset = new Int32Array(n);
        this.stride = new Int32Array(n);
        this.width = new Int32Array(n);
        this.height = new Int32Array(n);
        this.dstX = new Int32Array(n);
        this.dstY = new Int32Array(n);
        this.color = new Uint32Array(n);
        this.maskId = new Int32Array(n);
        this.maskW = new Int32Array(n);
        this.maskH = new Int32Array(n);
    }
}
export class EventReuse {
    program;
    // per event, whether it is still, and from when until when that holds
    still;
    from;
    until;
    renderedAt;
    drawnIn;
    records;
    kept = [];
    free = [];
    ownMasks = new OwnMaskStore(OWN_MASK_BYTES);
    frame = 0;
    constructor(program) {
        const count = program.eventCount;
        this.program = program;
        this.still = new Uint8Array(count);
        this.from = new Float64Array(count).fill(Infinity);
        this.until = new Float64Array(count);
        this.renderedAt = new Float64Array(count).fill(Number.NaN);
        this.drawnIn = new Int32Array(count);
        this.records = new Array(count).fill(null);
    }
    /** True when the event looks the same from `stillFrom` until `stillUntil`, around `timeMs`. @frameLoop */
    isStill(ev, timeMs) {
        if (timeMs < this.from[ev] || timeMs >= this.until[ev]) {
            // frame-loop-ignore: tokenizes the event the first time it is drawn
            this.program.ensureEvent(ev);
            this.still[ev] = this.scan(ev, timeMs) ? 1 : 0;
        }
        return this.still[ev] === 1;
    }
    /** @frameLoop */
    stillFrom(ev) {
        return this.from[ev];
    }
    /** @frameLoop */
    stillUntil(ev) {
        return this.until[ev];
    }
    /** Forgets every kept event, for a change of frame size, fonts or caches. */
    clear() {
        for (const ev of this.kept)
            this.records[ev]?.release();
    }
    /** Lets go of the records that hold evicted masks, and of those off the screen above a limit. @frameLoop */
    endFrame() {
        let n = 0;
        let over = this.kept.length - MAX_KEPT;
        for (let i = 0; i < this.kept.length; i++) {
            const ev = this.kept[i];
            const r = this.records[ev];
            if (this.drawnIn[ev] === this.frame || (over <= 0 && !r.hasEvicted())) {
                this.kept[n++] = ev;
                continue;
            }
            over--;
            r.release();
            // frame-loop-ignore: at most one record per event on screen
            this.free.push(r);
            this.records[ev] = null;
        }
        this.kept.length = n;
        this.frame++;
    }
    /** True when `ev` has kept images for this time that `replay` can draw. @frameLoop */
    canReplay(ev, timeMs) {
        const r = this.records[ev];
        if (!r?.valid || timeMs < r.from || timeMs >= r.until)
            return false;
        return !r.hasEvicted();
    }
    /** Appends the kept images of `ev` to `out` and fills `slot`. False when there are none. @frameLoop */
    replay(ev, out, slot, composites) {
        const r = this.records[ev];
        if (!r?.valid)
            return false;
        this.drawnIn[ev] = this.frame;
        for (let i = 0; i < r.count; i++) {
            out.add(r.buffers[i], r.offset[i], r.stride[i], r.width[i], r.height[i], r.dstX[i], r.dstY[i], r.color[i], r.maskId[i], r.maskW[i], r.maskH[i], r.owners[i] ?? null);
        }
        for (let i = 0; i < r.entries.length; i++)
            composites.touch(r.entries[i]);
        for (let i = 0; i < r.remote.length; i++)
            r.remote[i].touch();
        slot.eventIndex = ev;
        slot.layer = r.layer;
        slot.readOrder = r.readOrder;
        slot.top = r.top;
        slot.left = r.left;
        slot.width = r.boxWidth;
        slot.height = r.boxHeight;
        slot.detectCollisions = r.detectCollisions;
        slot.shiftDirection = r.shiftDirection;
        slot.shift = 0;
        return true;
    }
    /**
     * Keeps the images `out[start, end)` just built for `ev`. The masks the event made itself (vector
     * clips, backgrounds) last one frame in the pool, so copies of them are kept, each with an id of
     * its own for the atlas. An event whose copies do not fit the byte budget is not kept.
     *
     * @frameLoop
     */
    store(ev, timeMs, out, start, end, slot, runs, ownMasks, remote = null) {
        this.drawnIn[ev] = this.frame;
        if (!this.isStill(ev, timeMs))
            return;
        // what is shown for a single frame is not replayed, so keep it from its second render on
        const before = this.renderedAt[ev];
        this.renderedAt[ev] = timeMs;
        const from = this.from[ev];
        const until = this.until[ev];
        if (!(before >= from && before < until))
            return;
        let r = this.records[ev];
        if (!r) {
            // frame-loop-ignore: made for the most events on screen, then used again
            r = this.free.pop() ?? new ReuseRecord(this.ownMasks);
            this.records[ev] = r;
            // frame-loop-ignore: grows to the most events on screen
            this.kept.push(ev);
        }
        r.release();
        if (ownMasks && !this.keepOwnMasks(r, out, start, end))
            return;
        r.from = from;
        r.until = until;
        const n = end - start;
        // frame-loop-ignore: grows once per new maximum image count of the event
        r.fit(n);
        for (let i = 0; i < n; i++) {
            const s = start + i;
            r.buffers[i] = out.buffers[s];
            r.offset[i] = out.offset[s];
            r.stride[i] = out.stride[s];
            r.width[i] = out.width[s];
            r.height[i] = out.height[s];
            r.dstX[i] = out.dstX[s];
            r.dstY[i] = out.dstY[s];
            r.color[i] = out.color[s];
            r.maskId[i] = out.maskId[s];
            r.maskW[i] = out.maskW[s];
            r.maskH[i] = out.maskH[s];
            r.owners[i] = out.owners[s] ?? null;
        }
        r.count = n;
        for (let i = 0; i < (remote?.length ?? 0); i++) {
            // frame-loop-ignore: grows to the most masks the event has had
            r.remote.push(remote[i]);
        }
        for (let i = 0; i < (runs?.count ?? 0); i++) {
            const e = runs.images[i];
            if (!e)
                continue;
            // frame-loop-ignore: grows to the most composite entries the event has had
            r.entries.push(e);
        }
        r.layer = slot.layer;
        r.readOrder = slot.readOrder;
        r.top = slot.top;
        r.left = slot.left;
        r.boxWidth = slot.width;
        r.boxHeight = slot.height;
        r.detectCollisions = slot.detectCollisions;
        r.shiftDirection = slot.shiftDirection;
        r.valid = true;
    }
    // Copies the masks of `out[start, end)` that last one frame into buffers of the record, and points
    // the images at the copies. False, with nothing changed, when they do not fit the budget.
    /** @frameLoop */
    keepOwnMasks(r, out, start, end) {
        for (let s = start; s < end; s++) {
            if (!EventReuse.isOwnMask(out, s))
                continue;
            const copy = this.ownMasks.take(EventReuse.maskBytes(out, s));
            if (!copy) {
                r.release();
                return false;
            }
            // frame-loop-ignore: grows to the most own masks an event has had
            r.own.push(copy);
        }
        let k = 0;
        for (let s = start; s < end; s++) {
            if (!EventReuse.isOwnMask(out, s))
                continue;
            const copy = r.own[k++];
            const offset = out.offset[s];
            const last = offset + EventReuse.maskBytes(out, s);
            // the rows keep their stride, so the bytes between them are the same as before
            // frame-loop-ignore: one short lived view per mask, copied at memcpy speed
            const bytes = out.buffers[s].subarray(offset, last);
            copy.set(bytes);
            out.buffers[s] = copy;
            out.offset[s] = 0;
            out.maskId[s] = CompositeEntry.newMaskId();
            out.maskW[s] = out.width[s];
            out.maskH[s] = out.height[s];
        }
        return true;
    }
    // An image of a mask that lasts one frame, made by the event itself
    /** @frameLoop */
    static isOwnMask(out, s) {
        return (out.maskId[s] === 0 &&
            out.width[s] > 0 &&
            out.height[s] > 0 &&
            !out.owners[s]);
    }
    /** @frameLoop */
    static maskBytes(out, s) {
        return (out.height[s] - 1) * out.stride[s] + out.width[s];
    }
    // Finds whether the event is still at `timeMs`, and the times around it for which that holds. The
    // comparisons are those of evaluateEvent and interpolateAlpha.
    /** @frameLoop */
    scan(ev, timeMs) {
        const p = this.program;
        const start = p.eventStartMs[ev];
        const t = timeMs - start;
        this.from[ev] = -Infinity;
        this.until[ev] = Infinity;
        if (p.eventEffectKind[ev] !== EFF_NONE)
            return false;
        let from = -Infinity;
        let until = Infinity;
        const ops = p.opChunks[p.eventOpChunk[ev]];
        const end = p.eventOpEnd[ev];
        for (let ip = p.eventOpStart[ev]; ip < end; ip++) {
            const code = ops.opCode[ip];
            if (code === TAG_K || code === TAG_KF || code === TAG_KO || code === TAG_KT)
                return false;
            if (code !== TAG_T && code !== TAG_MOVE && code !== TAG_FADE)
                continue;
            // two changes, from t1 to t2 and from t3 to t4
            let t1 = ops.opI0[ip];
            const t2 = ops.opI1[ip];
            let t3 = Infinity;
            let t4 = Infinity;
            if (code === TAG_FADE) {
                t3 = ops.opI2[ip];
                t4 = ops.opI3[ip];
            }
            else if (code === TAG_MOVE) {
                t1++; // a move begins after the whole millisecond t1
            }
            if (t < t1) {
                until = Math.min(until, t1);
            }
            else if (t < t2) {
                return this.changing(ev, start + t1, start + t2);
            }
            else if (t < t3) {
                from = Math.max(from, t1, t2);
                until = Math.min(until, t3);
            }
            else if (t < t4) {
                return this.changing(ev, start + Math.max(t1, t2, t3), start + t4);
            }
            else {
                from = Math.max(from, t1, t2, t3, t4);
            }
        }
        this.from[ev] = start + from;
        this.until[ev] = start + until;
        return true;
    }
    /** @frameLoop */
    changing(ev, from, until) {
        this.from[ev] = from;
        this.until[ev] = until;
        return false;
    }
}
