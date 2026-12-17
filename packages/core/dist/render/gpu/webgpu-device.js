// The WebGPU tier. The same plan as WebGL2, but the masks are bytes in one storage buffer, the
// atlas (see LinearAtlas), and the fragment shader reads them from it. A batch sends its new
// masks with a few buffer writes, then one submit runs the filter jobs and draws one instanced
// quad per mask with premultiplied alpha blending. The next batch uploads after it in queue order.
import { BackendType } from '../frame-payload.js';
import { GpuBatcher, INSTANCE_INTS } from './gpu-batcher.js';
import { LinearAtlas, linearAtlasOptions, uploadPitch } from './webgpu-atlas.js';
import { MaskTarget, WebGpuFilterJobs } from './webgpu-filter-jobs.js';
import { WebGpuUploads } from './webgpu-uploads.js';
const SHADER = `
struct Frame { size: vec2f }
@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<storage, read> atlas: array<u32>;

struct Vertex {
  @builtin(position) position: vec4f,
  @location(0) local: vec2f,
  @location(1) @interpolate(flat) at: vec3i,
  @location(2) @interpolate(flat) color: vec4f,
}

@vertex
fn vs(@builtin(vertex_index) index: u32, @location(0) rect: vec4i, @location(1) place: vec4i) -> Vertex {
  let corner = vec2f(f32(index & 1u), f32(index >> 1u));
  let size = vec2f(rect.zw);
  let pos = vec2f(rect.xy) + corner * size;
  let clip = pos / frame.size * 2.0 - 1.0;
  let c = bitcast<u32>(place.w);
  var out: Vertex;
  out.position = vec4f(clip.x, -clip.y, 0.0, 1.0);
  out.local = corner * size;
  out.at = place.xyz;
  out.color = vec4f(f32((c >> 24u) & 255u), f32((c >> 16u) & 255u), f32((c >> 8u) & 255u), f32(c & 255u)) / 255.0;
  return out;
}

@fragment
fn fs(in: Vertex) -> @location(0) vec4f {
  // at.x is the byte of the first pixel in the atlas, at.y the bytes from row to row
  let p = vec2u(vec2i(in.local));
  let i = u32(in.at.x) + p.y * u32(in.at.y) + p.x;
  let cover = f32((atlas[i >> 2u] >> ((i & 3u) * 8u)) & 255u) / 255.0;
  // the alpha byte of a libass color is transparency
  let a = cover * (1.0 - in.color.a);
  return vec4f(in.color.rgb * a, a);
}
`;
const INSTANCE_BYTES = INSTANCE_INTS * 4;
// The values of GPUShaderStage, GPUBufferUsage and GPUTextureUsage, which the DOM types leave out
const SHADER_STAGE_VERTEX = 1;
const SHADER_STAGE_FRAGMENT = 2;
const BUFFER_MAP_READ = 1;
const BUFFER_COPY_SRC = 4;
const BUFFER_COPY_DST = 8;
const BUFFER_VERTEX = 32;
const BUFFER_UNIFORM = 64;
const BUFFER_STORAGE = 128;
const MAP_MODE_READ = 1;
// the most the atlas buffer takes, as in the other tiers
const ATLAS_LIMIT_BYTES = 256 * 1024 * 1024;
/**
 * The one WebGPU factory entry: asks for a device, then builds the device. It asks for an adapter
 * too unless the caller already has one.
 */
export async function createWebGpuDevice(canvas, limits = {}, given, filterArenaLimit, uploadOptions) {
    const gpu = globalThis.navigator?.gpu;
    if (!gpu)
        throw new Error('no WebGPU');
    const adapter = given ?? (await gpu.requestAdapter());
    if (!adapter)
        throw new Error('no WebGPU adapter');
    // the atlas is one storage buffer, so ask for as much binding size as it can use
    const bytes = Math.min(ATLAS_LIMIT_BYTES, adapter.limits.maxStorageBufferBindingSize, adapter.limits.maxBufferSize);
    const device = await adapter.requestDevice({
        requiredLimits: { maxStorageBufferBindingSize: bytes, maxBufferSize: bytes },
    });
    return new WebGpuDevice(canvas, gpu, device, limits, filterArenaLimit, uploadOptions);
}
export class WebGpuDevice {
    drawsOwners = true;
    backend = BackendType.WebGPU;
    canvas;
    device;
    context;
    pipeline;
    layout;
    frameBuffer;
    frameSize = new Float32Array(4);
    batcher;
    jobs;
    uploads;
    warm;
    fillTarget = new MaskTarget();
    borderTarget = new MaskTarget();
    shadowTarget = new MaskTarget();
    atlas = null;
    atlasPages = 0;
    // frames submitted and not yet reported done by the queue; one may wait behind another
    pending = 0;
    // The queue's completion of each unfinished present, oldest first
    unfinished = [];
    // made once, so a frame makes no closure
    frameDone = () => {
        this.pending--;
        this.unfinished.shift();
    };
    // A queue that fails will fail again on a new device of the adapter, so the loss is permanent.
    queueFailed = (error) => {
        this.frameDone();
        if (this.lost)
            return;
        this.lost = true;
        this.uploads.destroy();
        const reason = `the WebGPU queue failed: ${error instanceof Error ? error.message : String(error)}`;
        this.failFilters(reason);
        if (!this.closed)
            this.lostCallback?.(reason, true);
    };
    // descriptors reused for every pass, so a frame builds none
    colorAttachment = {
        view: undefined,
        clearValue: { r: 0, g: 0, b: 0, a: 0 },
        loadOp: 'clear',
        storeOp: 'store',
    };
    passDescriptor = {
        colorAttachments: [this.colorAttachment],
    };
    commands = [];
    bindGroup = null;
    instanceBuffer = null;
    instanceBytes = 0;
    width = 1;
    height = 1;
    lost = false;
    // destroy() was called, so the device the browser reports as destroyed is not a loss
    closed = false;
    lostCallback;
    filterFailureCallback;
    constructor(canvas, gpu, device, limits = {}, filterArenaLimit, uploadOptions) {
        this.canvas = canvas;
        this.device = device;
        const options = linearAtlasOptions(Math.min(device.limits.maxStorageBufferBindingSize, device.limits.maxBufferSize), limits);
        this.batcher = new GpuBatcher(options, new LinearAtlas(options), true);
        this.batcher.filterJobs = true;
        this.uploads = new WebGpuUploads(device, uploadOptions);
        this.jobs = new WebGpuFilterJobs(device, filterArenaLimit, undefined, this.uploads);
        const context = canvas.getContext('webgpu');
        if (!context)
            throw new Error('the canvas has no WebGPU context');
        this.context = context;
        const format = gpu.getPreferredCanvasFormat();
        context.configure({ device, format, alphaMode: 'premultiplied' });
        const module = device.createShaderModule({ code: SHADER });
        this.layout = device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: SHADER_STAGE_VERTEX, buffer: { type: 'uniform' } },
                {
                    binding: 1,
                    visibility: SHADER_STAGE_FRAGMENT,
                    buffer: { type: 'read-only-storage' },
                },
            ],
        });
        this.pipeline = device.createRenderPipeline({
            layout: device.createPipelineLayout({ bindGroupLayouts: [this.layout] }),
            vertex: {
                module,
                entryPoint: 'vs',
                buffers: [
                    {
                        arrayStride: INSTANCE_BYTES,
                        stepMode: 'instance',
                        attributes: [
                            { shaderLocation: 0, offset: 0, format: 'sint32x4' },
                            { shaderLocation: 1, offset: 16, format: 'sint32x4' },
                        ],
                    },
                ],
            },
            fragment: {
                module,
                entryPoint: 'fs',
                targets: [
                    {
                        format,
                        blend: {
                            color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
                            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
                        },
                    },
                ],
            },
            primitive: { topology: 'triangle-strip' },
        });
        this.frameBuffer = device.createBuffer({
            size: 16,
            usage: BUFFER_UNIFORM | BUFFER_COPY_DST,
        });
        device.addEventListener('uncapturederror', (event) => {
            this.failFilters(`a WebGPU error: ${event.error.message}`);
        });
        // the queue answers after the render pipeline is made
        this.warm = device.queue.onSubmittedWorkDone();
        void device.lost.then((info) => {
            // queueFailed gave the tier up already
            if (this.lost && !this.closed)
                return;
            this.lost = true;
            this.uploads.destroy();
            this.failFilters(`the WebGPU device was lost: ${info.message}`);
            if (!this.closed)
                this.lostCallback?.(`the WebGPU device was lost: ${info.message}`);
        });
    }
    /** Atlas counters since creation. */
    get atlasStats() {
        return this.batcher.stats;
    }
    /** Upload counters since creation: staging copies, fallbacks to writeBuffer, bytes held. */
    get uploadStats() {
        const u = this.uploads;
        return {
            ringAdds: u.ringAdds,
            fallbackAdds: u.fallbackAdds,
            writes: u.writes,
            stagingBytes: u.stagingBytes,
        };
    }
    /** Filter jobs run since creation, for tests and measurements. */
    get filterJobCount() {
        return this.jobs.runs;
    }
    resize(width, height) {
        this.canvas.width = width;
        this.canvas.height = height;
        this.width = width;
        this.height = height;
        this.frameSize[0] = width;
        this.frameSize[1] = height;
        if (!this.lost)
            this.device.queue.writeBuffer(this.frameBuffer, 0, this.frameSize);
    }
    whenWarm() {
        return this.warm;
    }
    // Busy means two frames are still unfinished, so a queue that reports late does not drop frames.
    ready() {
        return this.lost || this.pending < 2;
    }
    async whenReady(limitMs) {
        const start = performance.now();
        while (!this.ready()) {
            const left = limitMs - (performance.now() - start);
            if (left <= 0)
                return false;
            let timer;
            const timeout = new Promise((resolve) => {
                timer = setTimeout(resolve, left);
            });
            await Promise.race([this.unfinished[0], timeout]);
            clearTimeout(timer);
        }
        return true;
    }
    present(plan, matrix) {
        if (this.lost)
            return;
        const batcher = this.batcher;
        batcher.begin(plan, this.width, this.height, matrix);
        let first = true;
        while (batcher.next()) {
            this.ensureAtlas(batcher.atlas.depth);
            const encoder = this.device.createCommandEncoder();
            this.upload(plan, encoder);
            this.submit(first, batcher.count, encoder);
            first = false;
        }
        // a plan with nothing visible still clears the last frame
        if (first)
            this.submit(true, 0);
        this.pending++;
        this.unfinished.push(this.device.queue.onSubmittedWorkDone().then(this.frameDone, this.queueFailed));
    }
    clear() {
        if (!this.lost)
            this.submit(true, 0);
    }
    onLost(callback) {
        this.lostCallback = callback;
    }
    onFilterFailure(callback) {
        this.filterFailureCallback = callback;
    }
    // The compute pipelines build beside the frames: one needed before it is ready is made then (see
    // makePipeline in the filter jobs)
    prepareFilters() {
        // a failed queue is reported by whenWarm and by the first present
        void this.warm.then(() => this.jobs.startCompiling(), () => { });
    }
    // After a failed job the batcher asks for CPU pixels, so the frames that follow are right
    failFilters(reason) {
        if (!this.batcher.filterJobs)
            return;
        this.batcher.filterJobs = false;
        this.filterFailureCallback?.(reason);
    }
    destroy() {
        this.closed = true;
        this.lost = true;
        this.atlas?.destroy();
        this.jobs.destroy();
        this.uploads.destroy();
        this.instanceBuffer?.destroy();
        this.frameBuffer.destroy();
        this.context.unconfigure();
        this.device.destroy();
        this.atlas = null;
        this.instanceBuffer = null;
    }
    // The buffer grows when the atlas takes another page. The persistent pages are copied over.
    ensureAtlas(pages) {
        if (this.atlas && pages <= this.atlasPages)
            return;
        const size = this.batcher.atlas.pageSize;
        const buffer = this.device.createBuffer({
            size: pages * size,
            usage: BUFFER_STORAGE | BUFFER_COPY_SRC | BUFFER_COPY_DST,
        });
        if (this.atlas) {
            const first = this.batcher.atlas.scratchPages;
            const encoder = this.device.createCommandEncoder();
            encoder.copyBufferToBuffer(this.atlas, first * size, buffer, first * size, (this.atlasPages - first) * size);
            this.device.queue.submit([encoder.finish()]);
            this.atlas.destroy();
        }
        this.atlas = buffer;
        this.atlasPages = pages;
        this.bindGroup = this.device.createBindGroup({
            layout: this.layout,
            entries: [
                { binding: 0, resource: { buffer: this.frameBuffer } },
                { binding: 1, resource: { buffer } },
            ],
        });
    }
    // Sends the new masks of the batch and plans the jobs, which `encoder` runs before the draw
    upload(plan, encoder) {
        const b = this.batcher;
        const uploads = this.uploads;
        const atlas = this.atlas;
        for (let k = 0; k < b.uploadCount; k++) {
            // a rectangle a job already made has no width left
            if (b.upW[k] === 0)
                continue;
            if (b.upOwner[k]) {
                this.runJob(k, plan);
                continue;
            }
            uploads.add(atlas, b.upX[k], b.upBuffer[k], b.upOffset[k], b.upStride[k], b.upW[k], b.upH[k], uploadPitch(b.upStride[k], b.upW[k]));
        }
        this.jobs.endBatch(encoder);
        uploads.commit(encoder);
    }
    // Runs the filter chain of the composite that upload `k` belongs to, once for all the uploads
    // of that composite in this batch. Masks of it that are not in the batch come with a later one.
    runJob(k, plan) {
        const b = this.batcher;
        const owner = b.upOwner[k];
        if (!owner || !this.atlas)
            return;
        const fill = this.fillTarget;
        const border = this.borderTarget;
        const shadow = this.shadowTarget;
        fill.w = border.w = shadow.w = 0;
        // k is the earliest upload of the owner that is not done, so the list ends at it
        for (let j = b.lastUploadOf(owner); j >= 0; j = b.upPrevious[j]) {
            const id = b.upId[j];
            const t = id === owner.fbm.id ? fill : id === owner.fbmO.id ? border : shadow;
            t.w = b.upW[j];
            t.h = b.upH[j];
            t.offset = b.upX[j];
            b.upW[j] = 0;
        }
        if (this.jobs.run(owner, this.atlas, fill, border, shadow))
            return;
        // a job bigger than the largest arena: the masks come from the CPU
        if (!plan.cpuMasks)
            throw new Error('a plan with owners needs cpuMasks');
        const masks = plan.cpuMasks(owner);
        this.writeMask(fill, masks.bm);
        this.writeMask(border, masks.bmO);
        this.writeMask(shadow, masks.bmS);
    }
    writeMask(t, mask) {
        if (t.w === 0)
            return;
        this.uploads.add(this.atlas, t.offset, mask.buffer, 0, mask.stride, t.w, t.h, t.w);
    }
    /** The bytes of the atlas buffer from `offset`, for tests. */
    async readAtlas(offset, length) {
        const atlas = this.atlas;
        if (!atlas)
            throw new Error('the atlas has no buffer yet');
        const size = (length + 3) & ~3;
        const read = this.device.createBuffer({ size, usage: BUFFER_MAP_READ | BUFFER_COPY_DST });
        const encoder = this.device.createCommandEncoder();
        encoder.copyBufferToBuffer(atlas, offset, read, 0, size);
        this.device.queue.submit([encoder.finish()]);
        await read.mapAsync(MAP_MODE_READ);
        const bytes = new Uint8Array(read.getMappedRange().slice(0, length));
        read.unmap();
        read.destroy();
        return bytes;
    }
    // Draws `count` instances of the batch. `clear` empties the canvas first, which the first batch
    // of a frame does.
    submit(clear, count, encoder = this.device.createCommandEncoder()) {
        const device = this.device;
        const b = this.batcher;
        if (!this.instanceBuffer || b.instances.byteLength > this.instanceBytes) {
            this.instanceBuffer?.destroy();
            this.instanceBytes = Math.max(b.instances.byteLength, INSTANCE_BYTES);
            this.instanceBuffer = device.createBuffer({
                size: this.instanceBytes,
                usage: BUFFER_VERTEX | BUFFER_COPY_DST,
            });
        }
        if (count > 0) {
            device.queue.writeBuffer(this.instanceBuffer, 0, b.instances, 0, count * INSTANCE_INTS);
        }
        this.colorAttachment.view = this.context.getCurrentTexture().createView();
        this.colorAttachment.loadOp = clear ? 'clear' : 'load';
        const pass = encoder.beginRenderPass(this.passDescriptor);
        if (count > 0 && this.bindGroup) {
            pass.setPipeline(this.pipeline);
            pass.setBindGroup(0, this.bindGroup);
            pass.setVertexBuffer(0, this.instanceBuffer);
            pass.draw(4, count);
        }
        pass.end();
        this.commands[0] = encoder.finish();
        device.queue.submit(this.commands);
        this.uploads.afterSubmit();
    }
}
