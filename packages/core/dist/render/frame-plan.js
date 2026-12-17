// The frame plan: libass ASS_Image lists as typed arrays. 8-bit coverage masks with one color
// each, in blend order. Layout in spec 03 section 3.
const CHUNK_BYTES = 1 << 20;
// mask id, offset, width, height, x, y and color of a shown image
const SHOWN_FIELDS = 7;
/** Bytes for masks the renderer makes itself (vector clips, backgrounds), reused every frame. */
export class MaskPool {
    chunks = [];
    used = 0;
    cursor = 0;
    chunk = new Uint8Array(0); // the first run makes one
    /** Runs handed out since creation. */
    allocations = 0;
    /** Returns a run of `size` bytes, zeroed unless `zero` is false. @frameLoop */
    alloc(size, zero = true) {
        this.allocations++;
        if (this.cursor + size > this.chunk.length)
            this.nextChunk(size);
        // frame-loop-ignore: a view into the pooled chunk, no new buffer
        const out = this.chunk.subarray(this.cursor, this.cursor + size);
        this.cursor += size;
        if (zero)
            out.fill(0);
        return out;
    }
    /** Makes every earlier run available again. @frameLoop */
    reset() {
        this.used = 0;
        this.cursor = 0;
        this.chunk = this.chunks[0] ?? this.chunk;
    }
    /** @frameLoop */
    nextChunk(size) {
        if (this.chunk.length > 0)
            this.used++;
        let next = this.chunks[this.used];
        if (!next || next.length < size) {
            // frame-loop-ignore: grows only when a frame needs more mask bytes than any earlier one
            next = new Uint8Array(Math.max(CHUNK_BYTES, size));
            this.chunks[this.used] = next;
        }
        this.chunk = next;
        this.cursor = 0;
    }
}
export class FramePlan {
    count = 0;
    /** Time of the frame the plan was made for, in ms. */
    timeMs = 0;
    /** Size of the frame the plan was made for. */
    frameWidth = 0;
    frameHeight = 0;
    /** Counts up whenever the images differ from the previous plan. A plan kept for the same static events keeps its version. */
    version = 0;
    capacity;
    /** Backing bytes of each mask. A mask starts at `offset` and has `stride` bytes per row. */
    buffers;
    offset;
    stride;
    width;
    height;
    dstX;
    dstY;
    /** 0xRRGGBBAA as libass stores it. AA is transparency: 0 is opaque. */
    color;
    /** Id of the backing mask for atlas caching. 0 for a mask that lasts one frame. */
    maskId;
    /** Size of the whole backing mask when `maskId` is not 0. It starts at byte 0 of `buffers[i]`. */
    maskW;
    maskH;
    /**
     * The composite whose GPU-filtered mask the image draws, or null. The mask has no pixels in
     * `buffers[i]`: the device asks for them by `maskId` when the atlas does not hold the mask.
     */
    owners = [];
    /** Makes the filtered masks of an owner on the CPU, for what the device cannot filter. */
    cpuMasks = null;
    pool = new MaskPool();
    // The last finished image list, so a plan that draws the same images keeps its version
    shownCount = -1;
    shownWidth = 0;
    shownHeight = 0;
    shownBuffers = [];
    shownFields = new Int32Array(0);
    constructor(capacity = 64) {
        this.capacity = capacity;
        this.buffers = [];
        this.offset = new Int32Array(capacity);
        this.stride = new Int32Array(capacity);
        this.width = new Int32Array(capacity);
        this.height = new Int32Array(capacity);
        this.dstX = new Int32Array(capacity);
        this.dstY = new Int32Array(capacity);
        this.color = new Uint32Array(capacity);
        this.maskId = new Int32Array(capacity);
        this.maskW = new Int32Array(capacity);
        this.maskH = new Int32Array(capacity);
    }
    /** Empties the list and frees the pool bytes. @frameLoop */
    clear() {
        this.count = 0;
        this.pool.reset();
    }
    /** my_draw_bitmap. Returns the image index. @frameLoop */
    add(buffer, offset, stride, w, h, x, y, color, maskId = 0, maskW = 0, maskH = 0, owner = null) {
        const i = this.count;
        // frame-loop-ignore: grows once per new maximum image count
        if (i === this.capacity)
            this.grow(2 * i);
        this.buffers[i] = buffer;
        this.offset[i] = offset;
        this.stride[i] = stride;
        this.width[i] = w;
        this.height[i] = h;
        this.dstX[i] = x;
        this.dstY[i] = y;
        this.color[i] = color;
        this.maskId[i] = maskId;
        this.maskW[i] = maskW;
        this.maskH[i] = maskH;
        this.owners[i] = owner;
        this.count = i + 1;
        return i;
    }
    /**
     * Counts the version up unless the images match the last finished list, like
     * ass_detect_change. Masks without an id last one frame, so they count as changed. @frameLoop
     */
    finish() {
        const n = this.count;
        const same = n === this.shownCount &&
            this.frameWidth === this.shownWidth &&
            this.frameHeight === this.shownHeight &&
            this.sameImages();
        if (same)
            return;
        this.version++;
        this.shownCount = n;
        this.shownWidth = this.frameWidth;
        this.shownHeight = this.frameHeight;
        // frame-loop-ignore: grows only when a frame has more images than any earlier one
        if (this.shownFields.length < n * SHOWN_FIELDS)
            this.growShown();
        const f = this.shownFields;
        for (let i = 0; i < n; i++) {
            const o = i * SHOWN_FIELDS;
            f[o] = this.maskId[i];
            f[o + 1] = this.offset[i];
            f[o + 2] = this.width[i];
            f[o + 3] = this.height[i];
            f[o + 4] = this.dstX[i];
            f[o + 5] = this.dstY[i];
            f[o + 6] = this.color[i];
            this.shownBuffers[i] = this.buffers[i];
        }
    }
    growShown() {
        this.shownFields = new Int32Array(this.capacity * SHOWN_FIELDS);
    }
    /** @frameLoop */
    sameImages() {
        const f = this.shownFields;
        for (let i = 0; i < this.count; i++) {
            const o = i * SHOWN_FIELDS;
            const id = this.maskId[i];
            if (id === 0 || f[o] !== id || this.shownBuffers[i] !== this.buffers[i])
                return false;
            if (f[o + 1] !== this.offset[i] ||
                f[o + 2] !== this.width[i] ||
                f[o + 3] !== this.height[i]) {
                return false;
            }
            if (f[o + 4] !== this.dstX[i] ||
                f[o + 5] !== this.dstY[i] ||
                f[o + 6] !== (this.color[i] | 0)) {
                return false;
            }
        }
        return true;
    }
    grow(cap) {
        this.offset = FramePlan.growI32(this.offset, cap);
        this.stride = FramePlan.growI32(this.stride, cap);
        this.width = FramePlan.growI32(this.width, cap);
        this.height = FramePlan.growI32(this.height, cap);
        this.dstX = FramePlan.growI32(this.dstX, cap);
        this.dstY = FramePlan.growI32(this.dstY, cap);
        const color = new Uint32Array(cap);
        color.set(this.color);
        this.color = color;
        this.maskId = FramePlan.growI32(this.maskId, cap);
        this.maskW = FramePlan.growI32(this.maskW, cap);
        this.maskH = FramePlan.growI32(this.maskH, cap);
        this.capacity = cap;
    }
    static growI32(a, cap) {
        const b = new Int32Array(cap);
        b.set(a);
        return b;
    }
}
