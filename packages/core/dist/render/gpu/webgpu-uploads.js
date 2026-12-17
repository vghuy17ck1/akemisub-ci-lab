// Bytes that go from the worker to GPU buffers (the atlas and the arena of the filter jobs). A
// small ring of staging buffers that stay mapped is filled in place and copied to the target in
// the encoder of the batch, which costs about a third of `writeBuffer` for the same bytes. When no
// staging buffer is mapped, the bytes are gathered in an array and sent with `writeBuffer`.
import { bytesFor } from './webgpu-atlas.js';
const START_BYTES = 1024 * 1024;
// the largest staging buffer, and the largest run gathered for `writeBuffer`
const MAX_BYTES = 16 * 1024 * 1024;
const SLOTS = 4;
const MAX_RUNS = 256;
// values of GPUBufferUsage and GPUMapMode, which the DOM types leave out
const BUFFER_MAP_WRITE = 2;
const BUFFER_COPY_SRC = 4;
const MAP_MODE_WRITE = 2;
// slot states
const SLOT_MAPPED = 0;
const SLOT_OPEN = 1;
const SLOT_MAPPING = 2;
const SLOT_DEAD = 3;
class Slot {
    buffer;
    size;
    state = SLOT_MAPPED;
    view;
    used = 0;
    // set when the slot has runs to copy at the next commit
    pending = false;
    constructor(buffer, size, range) {
        this.buffer = buffer;
        this.size = size;
        this.view = new Uint8Array(range);
    }
}
class Run {
    target = null;
    dst = 0;
    src = 0;
    len = 0;
    slot = null;
}
export class WebGpuUploads {
    device;
    slotLimit;
    startBytes;
    maxBytes;
    slots = [];
    runs = [];
    runCount = 0;
    open = null;
    // slots whose copies are encoded and wait for the submit
    committed = [];
    dead = false;
    // the run gathered for `writeBuffer`
    bytes = new Uint8Array(0);
    jsTarget = null;
    jsStart = 0;
    jsUsed = 0;
    /** `writeBuffer` calls made since creation. */
    writes = 0;
    /** Masks and inputs copied into a staging buffer, and sent by `writeBuffer` for want of one. */
    ringAdds = 0;
    fallbackAdds = 0;
    constructor(device, options = {}) {
        this.device = device;
        this.slotLimit = options.slots ?? SLOTS;
        this.startBytes = options.startBytes ?? START_BYTES;
        this.maxBytes = options.maxBytes ?? MAX_BYTES;
    }
    /** Bytes of the staging buffers now, for measurements. */
    get stagingBytes() {
        let n = 0;
        for (const s of this.slots)
            if (s.state !== SLOT_DEAD)
                n += s.size;
        return n;
    }
    /**
     * Adds a `w` x `h` mask at byte `dst` (a multiple of 4) of `target`, rows `stride` apart in
     * `pixels` and `pitch` apart in the target (`w` or `stride`). The bytes are sent at `commit`.
     */
    add(target, dst, pixels, offset, stride, w, h, pitch) {
        const size = bytesFor(pitch, w, h);
        if (!this.dead && this.addToRing(target, dst, size)) {
            const slot = this.open;
            this.copyIn(slot.view, slot.used - size, pixels, offset, stride, w, h, pitch, size);
            this.ringAdds++;
            return;
        }
        this.fallbackAdds++;
        if (this.jsUsed > 0 && (target !== this.jsTarget || dst !== this.jsStart + this.jsUsed)) {
            this.flushGathered();
        }
        if (this.jsUsed + size > MAX_BYTES)
            this.flushGathered();
        if (this.jsUsed + size > this.bytes.length)
            this.grow(this.jsUsed + size);
        if (this.jsUsed === 0) {
            this.jsTarget = target;
            this.jsStart = dst;
        }
        this.copyIn(this.bytes, this.jsUsed, pixels, offset, stride, w, h, pitch, size);
        this.jsUsed += size;
    }
    /**
     * Encodes the copies of the bytes added since the last commit into `encoder`, and sends the
     * gathered bytes with `writeBuffer`. Call before the passes that read the targets.
     */
    commit(encoder) {
        this.flushGathered();
        if (this.runCount === 0)
            return;
        for (let k = 0; k < this.runCount; k++) {
            const run = this.runs[k];
            const slot = run.slot;
            if (slot.pending) {
                slot.pending = false;
                slot.view = EMPTY;
                slot.buffer.unmap();
                this.committed.push(slot);
            }
            encoder.copyBufferToBuffer(slot.buffer, run.src, run.target, run.dst, run.len);
            run.target = null;
            run.slot = null;
        }
        this.runCount = 0;
        this.open = null;
    }
    /** Maps the staging buffers again. Call right after the submit of the encoder of `commit`. */
    afterSubmit() {
        for (const slot of this.committed) {
            slot.state = SLOT_MAPPING;
            // frame-loop-ignore: one promise per staging buffer and submit, one map at a time
            slot.buffer.mapAsync(MAP_MODE_WRITE).then(() => {
                if (this.dead)
                    return;
                // frame-loop-ignore: the range of a mapped buffer is a new object each time
                slot.view = new Uint8Array(slot.buffer.getMappedRange());
                slot.used = 0;
                slot.state = SLOT_MAPPED;
            }, () => {
                slot.state = SLOT_DEAD;
            });
        }
        this.committed.length = 0;
    }
    /** Drops what was gathered and frees the staging buffers. Nothing is sent after this. */
    destroy() {
        this.dead = true;
        this.jsUsed = 0;
        this.runCount = 0;
        this.open = null;
        this.committed.length = 0;
        for (const slot of this.slots) {
            slot.state = SLOT_DEAD;
            slot.buffer.destroy();
        }
        this.slots.length = 0;
    }
    flushGathered() {
        if (this.jsUsed === 0)
            return;
        this.device.queue.writeBuffer(this.jsTarget, this.jsStart, this.bytes, 0, this.jsUsed);
        this.writes++;
        this.jsUsed = 0;
    }
    // Finds room for `size` bytes for `dst` in a staging buffer, and records the run. False when no
    // staging buffer is free.
    addToRing(target, dst, size) {
        if (this.runCount === MAX_RUNS)
            return false;
        let slot = this.open;
        const last = this.runCount > 0 ? this.runs[this.runCount - 1] : null;
        if (slot && slot.used + size <= slot.size) {
            if (last && last.slot === slot && last.target === target && last.dst + last.len === dst) {
                last.len += size;
                slot.used += size;
                return true;
            }
        }
        else {
            slot = this.acquire(size);
            if (!slot)
                return false;
        }
        let run = this.runs[this.runCount];
        if (!run) {
            // frame-loop-ignore: grows to the most runs of a commit, which MAX_RUNS bounds
            run = new Run();
            this.runs.push(run);
        }
        this.runCount++;
        run.target = target;
        run.dst = dst;
        run.src = slot.used;
        run.len = size;
        run.slot = slot;
        slot.used += size;
        slot.pending = true;
        this.open = slot;
        return true;
    }
    // A mapped staging buffer with `size` free bytes, which becomes the open one. A buffer that is
    // too small is replaced by a bigger one that is mapped from the start.
    acquire(size) {
        if (size > this.maxBytes)
            return null;
        let small = null;
        for (const slot of this.slots) {
            if (slot.state !== SLOT_MAPPED)
                continue;
            if (slot.size >= size) {
                slot.state = SLOT_OPEN;
                return slot;
            }
            if (!small || slot.size < small.size)
                small = slot;
        }
        if (small) {
            this.slots.splice(this.slots.indexOf(small), 1);
            small.buffer.destroy();
            return this.create(Math.max(size, small.size * 2));
        }
        if (this.slots.length < this.slotLimit)
            return this.create(Math.max(size, this.startBytes));
        return null;
    }
    create(want) {
        let size = this.startBytes;
        while (size < want)
            size *= 2;
        size = Math.min(size, this.maxBytes);
        const buffer = this.device.createBuffer({
            size,
            usage: BUFFER_MAP_WRITE | BUFFER_COPY_SRC,
            mappedAtCreation: true,
        });
        const slot = new Slot(buffer, size, buffer.getMappedRange());
        slot.state = SLOT_OPEN;
        this.slots.push(slot);
        return slot;
    }
    copyIn(into, at, pixels, offset, stride, w, h, pitch, size) {
        const used = pitch * (h - 1) + w;
        if (pitch === stride || stride === w) {
            // frame-loop-ignore: a short lived view per mask, the fastest way to copy it
            into.set(pixels.subarray(offset, offset + used), at);
        }
        else {
            for (let y = 0; y < h; y++) {
                // frame-loop-ignore: a short lived view per row
                into.set(pixels.subarray(offset + y * stride, offset + y * stride + w), at + y * w);
            }
        }
        into.fill(0, at + used, at + size);
    }
    grow(needed) {
        let size = Math.max(this.bytes.length, START_BYTES);
        while (size < needed)
            size *= 2;
        // frame-loop-ignore: grows to the largest run, which MAX_BYTES bounds
        const grown = new Uint8Array(size);
        grown.set(this.bytes.subarray(0, this.jsUsed));
        this.bytes = grown;
    }
}
const EMPTY = new Uint8Array(0);
