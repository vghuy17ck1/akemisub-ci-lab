// Turns a FramePlan into batches of atlas uploads and instances for the GPU tiers. Every image is
// cut to the frame. A mask with a `maskId` goes into the persistent atlas layers once and later
// frames only point at it. Other pixels, and masks too large to keep, are cut into tiles no larger
// than a page and uploaded to scratch layers. A batch ends when the atlas has no room left, and
// the device draws it before asking for the next, so the draw order of the plan holds and the
// atlas never grows past its limit.
// One instance per image, drawn as a quad that reads its pixels from the atlas with integer
// fetches (MIT, see THIRD_PARTY_NOTICES.md).
import { convertColor, IDENTITY_COLOR_MATRIX } from '../color-matrix.js';
import { GpuAtlas } from './gpu-atlas.js';
import { bytesFor, LINEAR_KEEP_SIDE, uploadPitch } from './webgpu-atlas.js';
/** Ints per instance: dstX, dstY, width, height, atlasX, atlasY, layer, color (0xRRGGBBAA). */
export const INSTANCE_INTS = 8;
const START_COUNT = 256;
const EMPTY_BYTES = new Uint8Array(0);
export class GpuBatcher {
    atlas;
    /** The batch: `count` instances of `INSTANCE_INTS` ints, in draw order. */
    instances = new Int32Array(START_COUNT * INSTANCE_INTS);
    count = 0;
    /**
     * What to upload before drawing the batch: `uploadCount` rectangles of `upW` x `upH` pixels that
     * start at byte `upOffset` of `upBuffer` (rows `upStride` apart) and go to `upX`, `upY` in
     * layer `upPage`.
     */
    uploadCount = 0;
    upBuffer = [];
    /** The composite whose filter job makes the rectangle (a whole mask), or null for bytes. */
    upOwner = [];
    /** The mask id of the rectangle, to tell the outputs of one composite apart. */
    upId = new Int32Array(START_COUNT);
    /** The upload of the same owner added before this one in the batch, or -1. */
    upPrevious = new Int32Array(START_COUNT);
    /** The latest upload of `owner` in the batch, or -1 when it has none. */
    lastUploadOf(owner) {
        return owner.uploadBatch === this.batchId ? owner.uploadLast : -1;
    }
    /** The device runs filter jobs, so masks of owners need no CPU pixels. Set before `begin`. */
    filterJobs = false;
    upStride = new Int32Array(START_COUNT);
    upOffset = new Int32Array(START_COUNT);
    upW = new Int32Array(START_COUNT);
    upH = new Int32Array(START_COUNT);
    upX = new Int32Array(START_COUNT);
    upY = new Int32Array(START_COUNT);
    upPage = new Int32Array(START_COUNT);
    /** Bytes uploaded since creation. */
    uploadedBytes = 0;
    pageSize;
    // masks up to this size stay in the atlas
    keepLimit;
    // the atlas is one run of bytes, a mask stored row by row (see LinearAtlas)
    linear;
    plan;
    // numbers the batches, so an owner's upload list from an earlier batch reads as empty
    batchId = 0;
    matrix = IDENTITY_COLOR_MATRIX;
    frameWidth = 0;
    frameHeight = 0;
    image = 0;
    loaded = false;
    // the visible part of the current image: frame position, size and offset into the image
    vx = 0;
    vy = 0;
    vw = 0;
    vh = 0;
    ox = 0;
    oy = 0;
    // next tile of the current image, relative to the visible part
    tileX = 0;
    tileY = 0;
    /** With `linear`, `atlas` is a LinearAtlas and instances carry a byte offset and a row stride. */
    constructor(options, atlas = new GpuAtlas(options), linear = false) {
        this.atlas = atlas;
        this.linear = linear;
        this.pageSize = options.pageSize;
        this.keepLimit = linear ? LINEAR_KEEP_SIDE : options.pageSize >> 1;
    }
    /** Counters since creation, for tests and measurements. */
    get stats() {
        const a = this.atlas;
        return {
            hits: a.hits,
            placed: a.placed,
            evictions: a.evictions,
            uploadedBytes: this.uploadedBytes,
        };
    }
    /** Starts a frame. Images outside the frame size are cut to it. */
    begin(plan, width, height, matrix = IDENTITY_COLOR_MATRIX) {
        this.plan = plan;
        this.frameWidth = width;
        this.frameHeight = height;
        this.matrix = matrix;
        this.image = 0;
        this.loaded = false;
        this.atlas.beginFrame();
    }
    /** Fills the next batch. Returns false when the plan has no more images. */
    next() {
        const plan = this.plan;
        this.count = 0;
        this.uploadCount = 0;
        this.batchId++;
        if (!plan)
            return false;
        this.atlas.beginBatch();
        while (this.loadImage(plan)) {
            if (this.keeps(plan) ? this.addKept(plan) : this.addTile(plan))
                continue;
            // an empty batch has room for any image, so a failure here is a bug
            if (this.count === 0)
                throw new Error('the atlas has no room for an image');
            break;
        }
        return this.count > 0;
    }
    keeps(plan) {
        const i = this.image;
        return (this.atlas.maxPages > 0 &&
            plan.maskId[i] !== 0 &&
            plan.maskW[i] > 0 &&
            plan.maskW[i] <= this.keepLimit &&
            plan.maskH[i] > 0 &&
            plan.maskH[i] <= this.keepLimit &&
            (!this.linear || plan.maskW[i] * plan.maskH[i] <= this.pageSize));
    }
    // An image of a mask that stays in the atlas. False when the batch is full.
    addKept(plan) {
        const i = this.image;
        const atlas = this.atlas;
        const id = plan.maskId[i];
        const stride = plan.stride[i];
        if (!atlas.find(id)) {
            const w = plan.maskW[i];
            const h = plan.maskH[i];
            const kept = this.linear ? atlas.keep(id, this.keptBytes(plan, i), 1) : atlas.keep(id, w, h);
            if (!kept)
                return false;
            const owner = plan.owners[i] ?? null;
            if (owner && this.filterJobs) {
                this.addUpload(EMPTY_BYTES, 0, 0, w, h, id, owner);
            }
            else {
                // the mask starts at byte 0 of its buffer
                this.addUpload(GpuBatcher.pixels(plan, i), stride, 0, w, h, id);
            }
        }
        // where the image sits in its mask
        const offset = plan.offset[i];
        const my = Math.floor(offset / stride);
        const mx = offset - my * stride;
        if (this.linear) {
            const pitch = this.keptPitch(plan, i);
            const at = atlas.x + (my + this.oy) * pitch + mx + this.ox;
            this.addInstance(plan, this.vx, this.vy, this.vw, this.vh, at, pitch, 0);
            this.image++;
            this.loaded = false;
            return true;
        }
        this.addInstance(plan, this.vx, this.vy, this.vw, this.vh, atlas.x + mx + this.ox, atlas.y + my + this.oy, atlas.page);
        this.image++;
        this.loaded = false;
        return true;
    }
    // The next tile of an image whose pixels last one frame. False when the batch is full.
    addTile(plan) {
        if (this.linear)
            return this.addBand(plan);
        const i = this.image;
        const w = Math.min(this.pageSize, this.vw - this.tileX);
        const h = Math.min(this.pageSize, this.vh - this.tileY);
        const atlas = this.atlas;
        if (!atlas.scratch(w, h))
            return false;
        const stride = plan.stride[i];
        const sx = this.ox + this.tileX;
        const sy = this.oy + this.tileY;
        this.addUpload(GpuBatcher.pixels(plan, i), stride, plan.offset[i] + sy * stride + sx, w, h, plan.maskId[i]);
        this.addInstance(plan, this.vx + this.tileX, this.vy + this.tileY, w, h, atlas.x, atlas.y, atlas.page);
        this.tileX += this.pageSize;
        if (this.tileX >= this.vw) {
            this.tileX = 0;
            this.tileY += this.pageSize;
            if (this.tileY >= this.vh) {
                this.tileY = 0;
                this.image++;
                this.loaded = false;
            }
        }
        return true;
    }
    // Linear atlas: the next band of rows of an image that lasts one frame, as wide as the image
    addBand(plan) {
        const i = this.image;
        const w = this.vw;
        const stride = plan.stride[i];
        const pitch = uploadPitch(stride, w);
        const h = Math.min(this.vh - this.tileY, Math.max(1, Math.floor(this.pageSize / pitch)));
        const atlas = this.atlas;
        if (!atlas.scratch(bytesFor(pitch, w, h), 1))
            return false;
        this.addUpload(GpuBatcher.pixels(plan, i), stride, plan.offset[i] + (this.oy + this.tileY) * stride + this.ox, w, h, plan.maskId[i]);
        this.addInstance(plan, this.vx, this.vy + this.tileY, w, h, atlas.x, pitch, 0);
        this.tileY += h;
        if (this.tileY >= this.vh) {
            this.tileY = 0;
            this.image++;
            this.loaded = false;
        }
        return true;
    }
    // Moves to an image with something visible. False after the last one.
    loadImage(plan) {
        while (!this.loaded) {
            if (this.image >= plan.count)
                return false;
            const i = this.image;
            const dstX = plan.dstX[i];
            const dstY = plan.dstY[i];
            const x0 = Math.max(0, dstX);
            const y0 = Math.max(0, dstY);
            const w = Math.min(this.frameWidth, dstX + plan.width[i]) - x0;
            const h = Math.min(this.frameHeight, dstY + plan.height[i]) - y0;
            if (w <= 0 || h <= 0) {
                this.image++;
                continue;
            }
            this.vx = x0;
            this.vy = y0;
            this.vw = w;
            this.vh = h;
            this.ox = x0 - dstX;
            this.oy = y0 - dstY;
            this.tileX = 0;
            this.tileY = 0;
            this.loaded = true;
        }
        return true;
    }
    // The bytes of an image's mask. Those of a GPU filtered mask are made on the CPU here when the
    // device has no filter job for them, like masks too big to stay in the atlas.
    static pixels(plan, i) {
        const owner = plan.owners[i];
        if (!owner)
            return plan.buffers[i];
        if (!plan.cpuMasks)
            throw new Error('a plan with owners needs cpuMasks');
        const masks = plan.cpuMasks(owner);
        const id = plan.maskId[i];
        if (id === owner.fbmO.id)
            return masks.bmO.buffer;
        if (id === owner.fbmS.id)
            return masks.bmS.buffer;
        return masks.bm.buffer;
    }
    // The row pitch of a kept mask in the linear atlas: the source stride when the rows are close,
    // and the width for a mask a filter job makes
    keptPitch(plan, i) {
        const w = plan.maskW[i];
        if (plan.owners[i] && this.filterJobs)
            return w;
        return uploadPitch(plan.stride[i], w);
    }
    keptBytes(plan, i) {
        const w = plan.maskW[i];
        return bytesFor(this.keptPitch(plan, i), w, plan.maskH[i]);
    }
    addUpload(buffer, stride, offset, w, h, id, owner = null) {
        const k = this.uploadCount;
        // frame-loop-ignore: grows only when a batch has more uploads than any earlier one
        if (k === this.upStride.length)
            this.growUploads(2 * k);
        this.upBuffer[k] = buffer;
        this.upOwner[k] = owner;
        this.upId[k] = id;
        this.upPrevious[k] = -1;
        if (owner) {
            this.upPrevious[k] = this.lastUploadOf(owner);
            owner.uploadBatch = this.batchId;
            owner.uploadLast = k;
        }
        this.upStride[k] = stride;
        this.upOffset[k] = offset;
        this.upW[k] = w;
        this.upH[k] = h;
        this.upX[k] = this.atlas.x;
        this.upY[k] = this.atlas.y;
        this.upPage[k] = this.atlas.page;
        this.uploadCount = k + 1;
        this.uploadedBytes += w * h;
    }
    addInstance(plan, x, y, w, h, ax, ay, page) {
        const k = this.count;
        // frame-loop-ignore: grows only when a frame has more images than any earlier one
        if (k * INSTANCE_INTS === this.instances.length)
            this.growInstances(2 * k);
        const o = k * INSTANCE_INTS;
        const inst = this.instances;
        inst[o] = x;
        inst[o + 1] = y;
        inst[o + 2] = w;
        inst[o + 3] = h;
        inst[o + 4] = ax;
        inst[o + 5] = ay;
        inst[o + 6] = page;
        const color = plan.color[this.image];
        inst[o + 7] = this.matrix === IDENTITY_COLOR_MATRIX ? color : convertColor(color, this.matrix);
        this.count = k + 1;
    }
    growInstances(capacity) {
        const inst = new Int32Array(capacity * INSTANCE_INTS);
        inst.set(this.instances);
        this.instances = inst;
    }
    growUploads(capacity) {
        this.upStride = GpuBatcher.grown(this.upStride, capacity);
        this.upId = GpuBatcher.grown(this.upId, capacity);
        this.upPrevious = GpuBatcher.grown(this.upPrevious, capacity);
        this.upOffset = GpuBatcher.grown(this.upOffset, capacity);
        this.upW = GpuBatcher.grown(this.upW, capacity);
        this.upH = GpuBatcher.grown(this.upH, capacity);
        this.upX = GpuBatcher.grown(this.upX, capacity);
        this.upY = GpuBatcher.grown(this.upY, capacity);
        this.upPage = GpuBatcher.grown(this.upPage, capacity);
    }
    static grown(a, capacity) {
        const b = new Int32Array(capacity);
        b.set(a);
        return b;
    }
}
