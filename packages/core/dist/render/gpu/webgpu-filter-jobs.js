// The filter chain of ass_composite_construct on the GPU (M14 phase 4): the Gaussian blur of
// ass_blur.c, the be box blur, ass_fix_outline and ass_shift_bitmap as WebGPU compute passes on
// int32 storage, with the int16 wraps of libass, so the masks match the CPU path byte for byte.
// The passes follow the blur spike in spikes/blur/.
//
// All the planes of a batch of jobs live in one storage buffer, the arena. The input masks go in
// at its start and are sent with one write; planes are cut from its end downwards and freed only
// for reuse inside a job. A job only plans its passes (one record each). The batch ends when the
// arena or the record list is full, and then the records are sorted by dependency level and
// pass kind, so one dispatch runs the same pass of many jobs. The last pass of a mask packs its
// bytes into the atlas buffer.
import { BlurGrowth, BlurMethod, GaussianBlur, restoreBlur } from '../../raster/blur.js';
import { FILTER_BORDER_STYLE_3, FILTER_FILL_IN_BORDER, FILTER_FILL_IN_SHADOW, FILTER_NONZERO_BORDER, FILTER_NONZERO_SHADOW, } from '../../raster/filter.js';
const SHADER = `
struct P {
  sw: i32, sh: i32, dw: i32, dh: i32, n: i32, sx: i32, sy: i32, pad: i32,
  gw: i32, gh: i32, gl: i32, gt: i32, ow: i32, oh: i32, ol: i32, ot: i32,
  coeff: array<vec4<i32>, 2>,
  fo: i32, so: i32, dof: i32,
  @size(148) tail: i32,
}
@group(0) @binding(0) var<storage, read_write> arena: array<i32>;
@group(0) @binding(1) var<storage, read> params: array<P>;
@group(0) @binding(2) var<storage, read_write> atlas: array<u32>;
var<private> p: P;

fn at(x: i32, y: i32) -> i32 {
  if (x < 0 || y < 0 || x >= p.sw || y >= p.sh) { return 0; }
  return arena[p.fo + y * p.sw + x];
}
fn i16w(v: i32) -> i32 { return (v << 16u) >> 16u; }
fn u16(v: i32) -> i32 { return v & 0xffff; }
fn cf(i: i32) -> i32 { return p.coeff[i / 4][i % 4]; }
fn shrinkf(a: i32, b: i32, c: i32, d: i32, e: i32, f: i32) -> i32 {
  var r = (a + b + e + f) >> 1u;
  r = (r + c + d) >> 1u;
  r = (r + b + e) >> 1u;
  return i16w((r + c + d + 2) >> 2u);
}
fn expandf(p1: i32, z0: i32, n1: i32) -> vec2<i32> {
  let r = u16((u16(p1 + n1) >> 1u) + z0) >> 1u;
  let rp = u16((u16(r + p1) >> 1u) + z0 + 1) >> 1u;
  let rn = u16((u16(r + n1) >> 1u) + z0 + 1) >> 1u;
  return vec2<i32>(i16w(rp), i16w(rn));
}
fn boxRow(x: i32, y: i32) -> i32 {
  if (y < 0 || y >= p.sh) { return 0; }
  return at(x - 1, y) + 2 * at(x, y) + at(x + 1, y);
}
fn put(x: i32, y: i32, v: i32) { arena[p.dof + y * p.dw + x] = v; }

// bytes of a mask with a row stride in sw, four to a word, to one int per pixel
@compute @workgroup_size(8, 8) fn load(@builtin(global_invocation_id) g: vec3<u32>) {
  p = params[g.z];
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.dw || y >= p.dh) { return; }
  let i = y * p.sw + x;
  put(x, y, (arena[p.fo + (i >> 2u)] >> u32((i & 3) * 8)) & 255);
}
// A mask of ints to bytes in the atlas, four pixels to a word. The invocations of a record are
// dw wide, n is the number of words.
@compute @workgroup_size(8, 8) fn store(@builtin(global_invocation_id) g: vec3<u32>) {
  p = params[g.z];
  let wi = i32(g.y) * p.dw + i32(g.x);
  if (i32(g.x) >= p.dw || wi >= p.n) { return; }
  let count = p.sw * p.sh;
  var word = 0u;
  for (var k = 0; k < 4; k++) {
    let i = wi * 4 + k;
    if (i < count) { word |= u32(arena[p.fo + i] & 255) << u32(k * 8); }
  }
  atlas[p.dof + wi] = word;
}
@compute @workgroup_size(8, 8) fn copyPlane(@builtin(global_invocation_id) g: vec3<u32>) {
  p = params[g.z];
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.dw || y >= p.dh) { return; }
  put(x, y, arena[p.fo + y * p.dw + x]);
}
@compute @workgroup_size(8, 8) fn unpack(@builtin(global_invocation_id) g: vec3<u32>) {
  p = params[g.z];
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.dw || y >= p.dh) { return; }
  let s = at(x, y);
  put(x, y, i16w(u16(((s << 7u) | (s >> 1u)) + 1) >> 1u));
}
@compute @workgroup_size(8, 8) fn pack(@builtin(global_invocation_id) g: vec3<u32>) {
  p = params[g.z];
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.dw || y >= p.dh) { return; }
  let v = at(x, y);
  var d = 8;
  if ((y & 1) == 1) { d = select(56, 24, (x & 1) == 1); } else { d = select(8, 40, (x & 1) == 1); }
  put(x, y, (u16(v - (v >> 8u) + d) >> 6u) & 0xff);
}
@compute @workgroup_size(8, 8) fn shrinkHorz(@builtin(global_invocation_id) g: vec3<u32>) {
  p = params[g.z];
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.dw || y >= p.dh) { return; }
  let b = 2 * x - 4;
  put(x, y, shrinkf(at(b, y), at(b + 1, y), at(b + 2, y), at(b + 3, y), at(b + 4, y), at(b + 5, y)));
}
@compute @workgroup_size(8, 8) fn shrinkVert(@builtin(global_invocation_id) g: vec3<u32>) {
  p = params[g.z];
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.dw || y >= p.dh) { return; }
  let b = 2 * y - 4;
  put(x, y, shrinkf(at(x, b), at(x, b + 1), at(x, b + 2), at(x, b + 3), at(x, b + 4), at(x, b + 5)));
}
@compute @workgroup_size(8, 8) fn expandHorz(@builtin(global_invocation_id) g: vec3<u32>) {
  p = params[g.z];
  let i = i32(g.x); let y = i32(g.y);
  if (2 * i >= p.dw || y >= p.dh) { return; }
  let r = expandf(at(i - 2, y), at(i - 1, y), at(i, y));
  put(2 * i, y, r.x);
  put(2 * i + 1, y, r.y);
}
@compute @workgroup_size(8, 8) fn expandVert(@builtin(global_invocation_id) g: vec3<u32>) {
  p = params[g.z];
  let x = i32(g.x); let i = i32(g.y);
  if (x >= p.dw || 2 * i >= p.dh) { return; }
  let r = expandf(at(x, i - 2), at(x, i - 1), at(x, i));
  put(x, 2 * i, r.x);
  put(x, 2 * i + 1, r.y);
}
@compute @workgroup_size(8, 8) fn blurHorz(@builtin(global_invocation_id) g: vec3<u32>) {
  p = params[g.z];
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.dw || y >= p.dh) { return; }
  let c = at(x - p.n, y);
  var acc = 0x8000;
  for (var i = p.n; i > 0; i--) {
    acc += i16w(at(x - p.n - i, y) - c) * cf(i - 1) + i16w(at(x - p.n + i, y) - c) * cf(i - 1);
  }
  put(x, y, i16w(c + (acc >> 16u)));
}
@compute @workgroup_size(8, 8) fn blurVert(@builtin(global_invocation_id) g: vec3<u32>) {
  p = params[g.z];
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.dw || y >= p.dh) { return; }
  let c = at(x, y - p.n);
  var acc = 0x8000;
  for (var i = p.n; i > 0; i--) {
    acc += i16w(at(x, y - p.n - i) - c) * cf(i - 1) + i16w(at(x, y - p.n + i) - c) * cf(i - 1);
  }
  put(x, y, i16w(c + (acc >> 16u)));
}
@compute @workgroup_size(8, 8) fn bePre(@builtin(global_invocation_id) g: vec3<u32>) {
  p = params[g.z];
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.dw || y >= p.dh) { return; }
  put(x, y, ((at(x, y) >> 1u) + 1) >> 1u);
}
@compute @workgroup_size(8, 8) fn bePost(@builtin(global_invocation_id) g: vec3<u32>) {
  p = params[g.z];
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.dw || y >= p.dh) { return; }
  let v = at(x, y);
  put(x, y, (v << 2u) - select(0, 1, v > 32));
}
@compute @workgroup_size(8, 8) fn beKernel(@builtin(global_invocation_id) g: vec3<u32>) {
  p = params[g.z];
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.dw || y >= p.dh) { return; }
  put(x, y, u16(boxRow(x, y - 1) + 2 * boxRow(x, y) + boxRow(x, y + 1)) >> 4u);
}

// first is the fill, second the border: the border keeps what the fill does not cover
@compute @workgroup_size(8, 8) fn fixOutline(@builtin(global_invocation_id) g: vec3<u32>) {
  p = params[g.z];
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.ow || y >= p.oh) { return; }
  let ov = arena[p.so + y * p.ow + x];
  let gx = p.ol + x - p.gl;
  let gy = p.ot + y - p.gt;
  var r = ov;
  if (gx >= 0 && gy >= 0 && gx < p.gw && gy < p.gh) {
    let gv = arena[p.fo + gy * p.gw + gx];
    r = select(0, ov - (gv >> 1u), ov > gv);
  }
  arena[p.dof + y * p.ow + x] = r;
}

// A column gives s/64 of its value to the next one, the last column keeps all of it.
// Values wrap at 256.
@compute @workgroup_size(8, 8) fn shiftHorz(@builtin(global_invocation_id) g: vec3<u32>) {
  p = params[g.z];
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.sw || y >= p.sh) { return; }
  let v = arena[p.fo + y * p.sw + x];
  var r = v;
  if (x < p.sw - 1) { r -= (v * p.sx) >> 6u; }
  if (x > 0) { r += (arena[p.fo + y * p.sw + x - 1] * p.sx) >> 6u; }
  arena[p.dof + y * p.sw + x] = r & 255;
}
@compute @workgroup_size(8, 8) fn shiftVert(@builtin(global_invocation_id) g: vec3<u32>) {
  p = params[g.z];
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.sw || y >= p.sh) { return; }
  let v = arena[p.fo + y * p.sw + x];
  var r = v;
  if (y < p.sh - 1) { r -= (v * p.sy) >> 6u; }
  if (y > 0) { r += (arena[p.fo + (y - 1) * p.sw + x] * p.sy) >> 6u; }
  arena[p.dof + y * p.sw + x] = r & 255;
}
`;
const OPS = [
    'unpack',
    'pack',
    'shrinkHorz',
    'shrinkVert',
    'expandHorz',
    'expandVert',
    'blurHorz',
    'blurVert',
    'bePre',
    'bePost',
    'beKernel',
    'fixOutline',
    'shiftHorz',
    'shiftVert',
    'load',
    'copyPlane',
    'store',
];
/** The names of the pass kinds, in the order of `opPasses`. */
export const FILTER_OP_NAMES = OPS;
// Indexes into OPS
const OP_UNPACK = 0;
const OP_PACK = 1;
const OP_SHRINK_HORZ = 2;
const OP_SHRINK_VERT = 3;
const OP_EXPAND_HORZ = 4;
const OP_EXPAND_VERT = 5;
const OP_BLUR_HORZ = 6;
const OP_BLUR_VERT = 7;
const OP_BE_PRE = 8;
const OP_BE_POST = 9;
const OP_BE_KERNEL = 10;
const OP_FIX_OUTLINE = 11;
const OP_SHIFT_HORZ = 12;
const OP_SHIFT_VERT = 13;
const OP_LOAD = 14;
const OP_COPY_PLANE = 15;
const OP_STORE = 16;
// The values of GPUBufferUsage, GPUShaderStage and GPUMapMode, which the DOM types leave out
const BUFFER_MAP_READ = 1;
const BUFFER_COPY_SRC = 4;
const BUFFER_COPY_DST = 8;
const BUFFER_STORAGE = 128;
const SHADER_STAGE_COMPUTE = 4;
const MAP_READ = 1;
// One record of the pass params is a struct P of 64 ints: the bytes between two dynamic offsets
const RECORD_INTS = 64;
const RECORD_BYTES = RECORD_INTS * 4;
// ints of P that hold values: the rest of a record is padding
const PARAM_INTS = 27;
const PARAM_FIRST = 24;
const PARAM_SECOND = 25;
const PARAM_DEST = 26;
// a batch ends when it has this many passes
const MAX_RECORDS = 16384;
// one dispatch runs at most this many records
const GROUP_RECORDS = 4096;
const MAX_LEVELS = 1024;
const SIZE_CLASSES = 16;
const START_ARENA_BYTES = 4 * 1024 * 1024;
const ARENA_LIMIT_BYTES = 64 * 1024 * 1024;
const START_STAGE_BYTES = 64 * 1024;
const STORE_ROW_WORDS = 512;
// thrown by the planner when the arena or a record list is full, and caught by `run`
const FULL = new Error('the batch of filter jobs is full');
/** A mask on the GPU: `w` x `h` int32 values at `off` words in the arena. */
class Plane {
    off = 0;
    w = 0;
    h = 0;
    left = 0;
    top = 0;
    // the pass that made it ran at this level, and a pass that reads it runs at a higher one
    level = 0;
    // the highest level of a pass that reads it
    readLevel = -1;
    // words of the region in the arena, which a smaller plane may take over once this is released
    capacity = 0;
    released = false;
}
/** Where a filtered mask goes in the atlas buffer, as a byte offset. A `w` of 0 skips it. */
export class MaskTarget {
    w = 0;
    h = 0;
    offset = 0;
}
export class WebGpuFilterJobs {
    device;
    // sends the input masks of a batch through the staging buffers when given
    uploads;
    computeLayout;
    pipelines = [];
    module;
    pipelineLayout;
    compiling = false;
    // both buffers are made by the first batch of jobs
    params = null;
    arenaLimitWords;
    arena = null;
    arenaWords;
    computeGroup = null;
    /** Jobs run since creation. */
    runs = 0;
    stats = {
        passes: 0,
        dispatches: 0,
        usefulThreads: 0,
        startedThreads: 0,
        batches: 0,
    };
    /** Passes sent since creation, by kind; the names are `FILTER_OP_NAMES`. */
    opPasses = new Int32Array(OPS.length);
    // the input masks of the batch, padded to words, and how many words are in use
    stage = new Uint8Array(START_STAGE_BYTES);
    inputWords = 0;
    // planes are cut downwards from the end of the arena: the lowest word in use
    planeTop;
    planes = [];
    planeCount = 0;
    raw = new Plane();
    // the passes of the batch: params, kind, level and invocation size of each
    records = new Int32Array(MAX_RECORDS * RECORD_INTS);
    emitted = new Int32Array(MAX_RECORDS * RECORD_INTS);
    recordOp = new Int32Array(MAX_RECORDS);
    recordLevel = new Int32Array(MAX_RECORDS);
    recordGx = new Int32Array(MAX_RECORDS);
    recordGy = new Int32Array(MAX_RECORDS);
    recordKey = new Int32Array(MAX_RECORDS);
    order = new Int32Array(MAX_RECORDS);
    spare = new Int32Array(MAX_RECORDS);
    recordCount = 0;
    // the dispatches of the batch: first record, record count, kind and workgroup counts
    groupFirst = new Int32Array(MAX_RECORDS);
    groupCount = new Int32Array(MAX_RECORDS);
    groupOp = new Int32Array(MAX_RECORDS);
    groupX = new Int32Array(MAX_RECORDS);
    groupY = new Int32Array(MAX_RECORDS);
    paramData = new Int32Array(PARAM_INTS);
    offsets = new Uint32Array(1);
    atlas = null;
    unusedAtlas = null;
    // the destination of a store pass: its offset is the word of the atlas that the mask starts at
    storeTarget = new Plane();
    gaussian = new GaussianBlur();
    methodX = new BlurMethod();
    methodY = new BlurMethod();
    growth = new BlurGrowth();
    /** `arenaLimit` is the most bytes the arena of planes grows to, `arenaStart` where it starts. */
    constructor(device, arenaLimit = ARENA_LIMIT_BYTES, arenaStart = START_ARENA_BYTES, uploads = null) {
        this.device = device;
        this.uploads = uploads;
        if (device.limits.minStorageBufferOffsetAlignment > RECORD_BYTES) {
            throw new Error('the device needs a larger offset alignment than the filter jobs use');
        }
        const limit = Math.min(arenaLimit, device.limits.maxStorageBufferBindingSize, device.limits.maxBufferSize);
        this.arenaLimitWords = Math.floor(limit / 4);
        this.arenaWords = Math.min(this.arenaLimitWords, Math.floor(arenaStart / 4));
        this.planeTop = this.arenaWords;
        this.module = device.createShaderModule({ code: SHADER });
        // an explicit layout, since an automatic one leaves out bindings an entry point does not use
        this.computeLayout = device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: SHADER_STAGE_COMPUTE, buffer: { type: 'storage' } },
                {
                    binding: 1,
                    visibility: SHADER_STAGE_COMPUTE,
                    buffer: {
                        type: 'read-only-storage',
                        hasDynamicOffset: true,
                        minBindingSize: RECORD_BYTES,
                    },
                },
                { binding: 2, visibility: SHADER_STAGE_COMPUTE, buffer: { type: 'storage' } },
            ],
        });
        this.pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [this.computeLayout] });
        for (let op = 0; op < OPS.length; op++)
            this.pipelines.push(undefined);
    }
    /**
     * Starts making the pipelines, in parallel: one after the other they hold up the first frame by
     * about 200 ms. The device calls it once the first frame can go out, so they do not compete with
     * the render pipeline.
     */
    startCompiling() {
        if (this.compiling)
            return;
        this.compiling = true;
        for (let op = 0; op < OPS.length; op++) {
            this.device
                .createComputePipelineAsync({
                layout: this.pipelineLayout,
                compute: { module: this.module, entryPoint: OPS[op] },
            })
                .then((pipeline) => {
                this.pipelines[op] ??= pipeline;
            })
                // a pipeline that failed is made again when it is used, and reports its error there
                .catch(() => { });
        }
    }
    // A frame that needs a pipeline before its parallel build is done waits for it here
    makePipeline(op) {
        const pipeline = this.device.createComputePipeline({
            layout: this.pipelineLayout,
            compute: { module: this.module, entryPoint: OPS[op] },
        });
        this.pipelines[op] = pipeline;
        return pipeline;
    }
    /** Bytes of the arena now, for tests and measurements. */
    get arenaBytes() {
        return this.arenaWords * 4;
    }
    /**
     * Plans the filter chain of `e`, and the packing of each mask with a target of size into the
     * atlas buffer. The commands go out with the batch, at `endBatch`. The composite's unfiltered
     * masks are taken from the CPU. False when the job needs more than the largest arena: nothing
     * is planned then and the caller needs the masks from the CPU.
     */
    run(e, atlas, bm, bmO, bmS) {
        if (this.atlas !== atlas) {
            this.endBatch();
            this.atlas = atlas;
            this.computeGroup = null;
        }
        for (;;) {
            const empty = this.recordCount === 0 && this.inputWords === 0;
            const records = this.recordCount;
            const input = this.inputWords;
            const top = this.planeTop;
            try {
                this.planeCount = 0;
                const out = this.encodeChain(e);
                this.addOutput(out.bm, bm);
                this.addOutput(out.bmO, bmO);
                this.addOutput(out.bmS, bmS);
                this.runs++;
                return true;
            }
            catch (error) {
                if (error !== FULL)
                    throw error;
                this.recordCount = records;
                this.inputWords = input;
                this.planeTop = top;
                // a job that does not fit an empty batch needs a bigger arena
                if (empty && !this.growArena())
                    return false;
                if (!empty)
                    this.endBatch();
            }
        }
    }
    /**
     * Sends the jobs `run` has planned since the last call. They go into `encoder` when it is given,
     * and the caller submits it before the frame draws. Otherwise they are submitted here.
     */
    endBatch(encoder) {
        if (this.recordCount === 0)
            return;
        const own = encoder ?? this.device.createCommandEncoder();
        this.encodeCompute(own);
        if (!encoder) {
            this.device.queue.submit([own.finish()]);
            this.uploads?.afterSubmit();
        }
        this.stats.batches++;
        this.resetBatch();
    }
    /** Runs the chain of `e` and reads the three masks back. For tests. */
    async readFiltered(e) {
        this.endBatch();
        let out;
        for (;;) {
            try {
                this.planeCount = 0;
                out = this.encodeChain(e);
                break;
            }
            catch (error) {
                if (error !== FULL)
                    throw error;
                this.resetBatch();
                if (!this.growArena())
                    throw new Error('a filter job needs more than the arena');
            }
        }
        const encoder = this.device.createCommandEncoder();
        this.encodeCompute(encoder);
        const reads = [out.bm, out.bmO, out.bmS].map((plane) => {
            if (!plane)
                return null;
            const bytes = plane.w * plane.h * 4;
            const read = this.device.createBuffer({
                size: bytes,
                usage: BUFFER_MAP_READ | BUFFER_COPY_DST,
            });
            encoder.copyBufferToBuffer(this.arena, plane.off * 4, read, 0, bytes);
            return { buffer: read, w: plane.w, h: plane.h };
        });
        this.device.queue.submit([encoder.finish()]);
        this.uploads?.afterSubmit();
        this.resetBatch();
        const [bm, bmO, bmS] = await Promise.all(reads.map((r) => this.finishReadback(r)));
        return { bm: bm ?? null, bmO: bmO ?? null, bmS: bmS ?? null };
    }
    destroy() {
        this.arena?.destroy();
        this.params?.destroy();
        this.unusedAtlas?.destroy();
        this.recordCount = 0;
        this.inputWords = 0;
    }
    makeArena() {
        // frame-loop-ignore: made once, and again after the arena grew
        return this.device.createBuffer({
            size: this.arenaWords * 4,
            usage: BUFFER_STORAGE | BUFFER_COPY_SRC | BUFFER_COPY_DST,
        });
    }
    // The atlas binding of a read back (`readFiltered`), which packs no mask
    scratchAtlas() {
        this.unusedAtlas ??= this.device.createBuffer({ size: 16, usage: BUFFER_STORAGE });
        return this.unusedAtlas;
    }
    makeParams() {
        // frame-loop-ignore: made once
        return this.device.createBuffer({
            size: (MAX_RECORDS + GROUP_RECORDS) * RECORD_BYTES,
            usage: BUFFER_STORAGE | BUFFER_COPY_DST,
        });
    }
    makeComputeGroup(atlas) {
        return this.device.createBindGroup({
            layout: this.computeLayout,
            entries: [
                { binding: 0, resource: { buffer: this.arena } },
                {
                    binding: 1,
                    resource: { buffer: this.params, size: GROUP_RECORDS * RECORD_BYTES },
                },
                { binding: 2, resource: { buffer: atlas } },
            ],
        });
    }
    // Doubles the arena of an empty batch. False when it is at its limit.
    growArena() {
        if (this.arenaWords >= this.arenaLimitWords)
            return false;
        this.arenaWords = Math.min(this.arenaLimitWords, this.arenaWords * 2);
        this.arena?.destroy();
        this.arena = null;
        this.computeGroup = null;
        this.planeTop = this.arenaWords;
        return true;
    }
    resetBatch() {
        this.recordCount = 0;
        this.inputWords = 0;
        this.planeTop = this.arenaWords;
    }
    // Sends the inputs and the params and encodes the compute pass of the batch
    encodeCompute(encoder) {
        const queue = this.device.queue;
        this.arena ??= this.makeArena();
        this.params ??= this.makeParams();
        if (this.inputWords > 0) {
            const bytes = this.inputWords * 4;
            if (this.uploads)
                this.uploads.add(this.arena, 0, this.stage, 0, bytes, bytes, 1, bytes);
            else
                queue.writeBuffer(this.arena, 0, this.stage, 0, bytes);
        }
        this.uploads?.commit(encoder);
        const n = this.recordCount;
        if (n === 0)
            return;
        this.stats.passes += n;
        for (let r = 0; r < n; r++) {
            const op = this.recordOp[r];
            this.opPasses[op] = this.opPasses[op] + 1;
        }
        const groups = this.groupRecords();
        queue.writeBuffer(this.params, 0, this.emitted, 0, n * RECORD_INTS);
        const group = this.computeGroup ?? this.makeComputeGroup(this.atlas ?? this.scratchAtlas());
        this.computeGroup = group;
        const pass = encoder.beginComputePass();
        let lastOp = -1;
        for (let g = 0; g < groups; g++) {
            const op = this.groupOp[g];
            if (op !== lastOp) {
                pass.setPipeline(this.pipelines[op] ?? this.makePipeline(op));
                lastOp = op;
            }
            this.offsets[0] = this.groupFirst[g] * RECORD_BYTES;
            pass.setBindGroup(0, group, this.offsets, 0, 1);
            pass.dispatchWorkgroups(this.groupX[g], this.groupY[g], this.groupCount[g]);
        }
        pass.end();
        this.stats.dispatches += groups;
    }
    // Sorts the records by level, kind and size class, and makes one dispatch of each run of equal
    // ones. A pass reads only planes of a lower level, so the passes of a run do not depend on each
    // other. Returns the number of dispatches.
    groupRecords() {
        const n = this.recordCount;
        const order = this.order;
        const keys = this.recordKey;
        for (let r = 0; r < n; r++) {
            const level = this.recordLevel[r];
            const side = Math.max(Math.ceil(this.recordGx[r] / 8), Math.ceil(this.recordGy[r] / 8), 1);
            const size = Math.min(SIZE_CLASSES - 1, 32 - Math.clz32(side - 1));
            keys[r] = ((level * OPS.length + this.recordOp[r]) * SIZE_CLASSES + size) | 0;
            order[r] = r;
        }
        this.sortByKey(n);
        let groups = 0;
        let at = 0;
        for (let i = 0; i < n;) {
            const key = keys[order[i]];
            let j = i + 1;
            while (j < n && j - i < GROUP_RECORDS && keys[order[j]] === key)
                j++;
            let gx = 1;
            let gy = 1;
            for (let k = i; k < j; k++) {
                const r = order[k];
                const cx = Math.ceil(this.recordGx[r] / 8);
                const cy = Math.ceil(this.recordGy[r] / 8);
                if (cx > gx)
                    gx = cx;
                if (cy > gy)
                    gy = cy;
                this.stats.usefulThreads += this.recordGx[r] * this.recordGy[r];
                const from = r * RECORD_INTS;
                const to = (at + k - i) * RECORD_INTS;
                for (let v = 0; v < PARAM_INTS; v++)
                    this.emitted[to + v] = this.records[from + v];
            }
            this.groupFirst[groups] = at;
            this.groupCount[groups] = j - i;
            this.groupOp[groups] = this.recordOp[order[i]];
            this.groupX[groups] = gx;
            this.groupY[groups] = gy;
            this.stats.startedThreads += gx * 8 * gy * 8 * (j - i);
            at += j - i;
            groups++;
            i = j;
        }
        return groups;
    }
    // Merge sort of order[0, n) by key, which keeps the planning order of equal keys
    sortByKey(n) {
        const keys = this.recordKey;
        let from = this.order;
        let to = this.spare;
        for (let width = 1; width < n; width *= 2) {
            for (let lo = 0; lo < n; lo += 2 * width) {
                const mid = Math.min(lo + width, n);
                const hi = Math.min(lo + 2 * width, n);
                let a = lo;
                let b = mid;
                for (let t = lo; t < hi; t++) {
                    if (a < mid &&
                        (b >= hi || keys[from[a]] <= keys[from[b]])) {
                        to[t] = from[a++];
                    }
                    else {
                        to[t] = from[b++];
                    }
                }
            }
            const swap = from;
            from = to;
            to = swap;
        }
        if (from !== this.order)
            for (let k = 0; k < n; k++)
                this.order[k] = from[k];
    }
    // Notes a finished plane that goes into the atlas: a pass packs its bytes at the mask's offset
    addOutput(plane, target) {
        if (!plane || target.w === 0)
            return;
        const words = (plane.w * plane.h + 3) >> 2;
        // the invocations of the pass fill rows of at most this many words
        const gx = Math.min(words, STORE_ROW_WORDS);
        const gy = Math.ceil(words / gx);
        const d = this.paramData;
        d.fill(0);
        d[0] = plane.w;
        d[1] = plane.h;
        d[2] = gx;
        d[3] = gy;
        d[4] = words;
        this.storeTarget.off = target.offset >> 2;
        this.dispatch(OP_STORE, plane, plane, this.storeTarget, gx, gy);
    }
    // A plane for a pass that reads planes of level `inLevel`. The region of a released plane of the
    // job is reused when it is big enough and no pass of that level or above reads it, because the
    // dispatches run in level order.
    plane(w, h, left, top, inLevel) {
        const words = w * h;
        let p;
        for (let k = 0; k < this.planeCount; k++) {
            const q = this.planes[k];
            if (q.released && q.capacity >= words && q.readLevel <= inLevel) {
                p = q;
                break;
            }
        }
        if (!p) {
            if (this.planeTop - words < this.inputWords)
                throw FULL;
            p = this.planes[this.planeCount];
            if (!p) {
                // frame-loop-ignore: grows only when a job has more planes than any earlier one
                p = new Plane();
                this.planes.push(p);
            }
            this.planeCount++;
            this.planeTop -= words;
            p.off = this.planeTop;
            p.capacity = words;
        }
        p.released = false;
        p.w = w;
        p.h = h;
        p.left = left;
        p.top = top;
        p.level = 0;
        p.readLevel = -1;
        return p;
    }
    // The plane is not read again, so a later pass may write over it
    release(plane) {
        if (plane)
            plane.released = true;
    }
    // The chain of CompositeBuilder.applyFilters. The two must stay in step.
    encodeChain(e) {
        const flags = e.flags;
        const r2x = restoreBlur(e.blurX);
        const r2y = restoreBlur(e.blurY);
        let bm = this.uploadBitmap(e.bm);
        let bmO = this.uploadBitmap(e.bmO);
        if (bm && (!(flags & FILTER_NONZERO_BORDER) || flags & FILTER_BORDER_STYLE_3)) {
            bm = this.filterMask(bm, r2x, r2y, e.be);
        }
        if (bmO)
            bmO = this.filterMask(bmO, r2x, r2y, e.be);
        if (!(flags & FILTER_FILL_IN_BORDER) && !(flags & FILTER_FILL_IN_SHADOW)) {
            bmO = this.fixOutlineOrKeep(bm, bmO);
        }
        let bmS = null;
        if (flags & FILTER_NONZERO_SHADOW) {
            if (flags & FILTER_NONZERO_BORDER) {
                bmS = this.copy(bmO);
                if (flags & FILTER_FILL_IN_BORDER && !(flags & FILTER_FILL_IN_SHADOW)) {
                    bmS = this.fixOutlineOrKeep(bm, bmS);
                }
            }
            else if (flags & FILTER_BORDER_STYLE_3) {
                bmS = this.copy(bmO);
                this.release(bmO);
                bmO = null;
            }
            else {
                bmS = this.copy(bm);
            }
            if (bmS) {
                const sx = e.shadowX & 63;
                const sy = e.shadowY & 63;
                if (sx || sy)
                    bmS = this.shift(bmS, sx, sy);
                bmS.left = e.fbmS.left;
                bmS.top = e.fbmS.top;
            }
        }
        if (flags & FILTER_FILL_IN_SHADOW && !(flags & FILTER_FILL_IN_BORDER)) {
            bmO = this.fixOutlineOrKeep(bm, bmO);
        }
        return { bm, bmO, bmS };
    }
    fixOutlineOrKeep(g, o) {
        if (!g || !o)
            return o;
        return this.fixOutline(g, o);
    }
    uploadBitmap(bm) {
        if (bm.w === 0 || bm.h === 0)
            return null;
        return this.uploadPlane(bm.buffer, bm.w, bm.h, bm.stride, bm.left, bm.top);
    }
    uploadPlane(pixels, w, h, stride, left, top) {
        // the bytes go up as they are, and a pass turns them into ints
        const bytes = stride * h;
        const words = (bytes + 3) >> 2;
        const raw = this.raw;
        raw.off = this.inputWords;
        raw.level = -1;
        if (raw.off + words > this.planeTop)
            throw FULL;
        if (this.stage.length < words * 4 + raw.off * 4)
            this.growStage(words * 4 + raw.off * 4);
        this.stage.set(pixels.subarray(0, bytes), raw.off * 4);
        this.inputWords += words;
        const plane = this.plane(w, h, left, top, raw.level);
        const d = this.paramData;
        d.fill(0);
        d[0] = stride;
        d[2] = w;
        d[3] = h;
        this.dispatch(OP_LOAD, raw, raw, plane, w, h);
        return plane;
    }
    growStage(bytes) {
        let size = this.stage.length;
        while (size < bytes)
            size *= 2;
        // frame-loop-ignore: grows to the most input bytes of a batch, which the arena limits
        const grown = new Uint8Array(size);
        grown.set(this.stage.subarray(0, this.inputWords * 4));
        this.stage = grown;
    }
    // synthBlur: the Gaussian when a radius is above 0.001, then be passes of the box blur
    filterMask(plane, r2x, r2y, be) {
        let p = plane;
        if (r2x > 0.001 || r2y > 0.001)
            p = this.gaussianBlur(p, r2x, r2y);
        if (be > 0) {
            let n = be - 1;
            if (n > 0) {
                p = this.pass(OP_BE_PRE, p, p.w, p.h);
                for (; n > 0; n--)
                    p = this.pass(OP_BE_KERNEL, p, p.w, p.h);
                p = this.pass(OP_BE_POST, p, p.w, p.h);
            }
            p = this.pass(OP_BE_KERNEL, p, p.w, p.h);
        }
        return p;
    }
    // ass_gaussian_blur: the mask grows on every side
    gaussianBlur(plane, r2x, r2y) {
        const growth = this.growth;
        if (!this.gaussian.growth(plane.w, plane.h, r2x, r2y, growth))
            return plane;
        const bx = this.methodX;
        const by = this.methodY;
        this.gaussian.method(bx, r2x);
        this.gaussian.method(by, r2y);
        let p = this.pass(OP_UNPACK, plane, plane.w, plane.h);
        for (let i = 0; i < by.level; i++)
            p = this.pass(OP_SHRINK_VERT, p, p.w, (p.h + 5) >> 1);
        for (let i = 0; i < bx.level; i++)
            p = this.pass(OP_SHRINK_HORZ, p, (p.w + 5) >> 1, p.h);
        p = this.pass(OP_BLUR_HORZ, p, p.w + 2 * bx.radius, p.h, bx.radius, bx.coeff);
        p = this.pass(OP_BLUR_VERT, p, p.w, p.h + 2 * by.radius, by.radius, by.coeff);
        for (let i = 0; i < bx.level; i++)
            p = this.pass(OP_EXPAND_HORZ, p, 2 * p.w + 4, p.h);
        for (let i = 0; i < by.level; i++)
            p = this.pass(OP_EXPAND_VERT, p, p.w, 2 * p.h + 4);
        p = this.pass(OP_PACK, p, p.w, p.h);
        p.left = plane.left - growth.dx;
        p.top = plane.top - growth.dy;
        return p;
    }
    // `o` is released
    fixOutline(g, o) {
        const out = this.plane(o.w, o.h, o.left, o.top, Math.max(g.level, o.level));
        const d = this.paramData;
        d.fill(0);
        d[8] = g.w;
        d[9] = g.h;
        d[10] = g.left;
        d[11] = g.top;
        d[12] = o.w;
        d[13] = o.h;
        d[14] = o.left;
        d[15] = o.top;
        this.dispatch(OP_FIX_OUTLINE, g, o, out, o.w, o.h);
        this.release(o);
        return out;
    }
    shift(plane, sx, sy) {
        let p = plane;
        if (sx)
            p = this.shiftPass(OP_SHIFT_HORZ, p, sx, 0);
        if (sy)
            p = this.shiftPass(OP_SHIFT_VERT, p, 0, sy);
        return p;
    }
    shiftPass(op, plane, sx, sy) {
        const out = this.plane(plane.w, plane.h, plane.left, plane.top, plane.level);
        const d = this.paramData;
        d.fill(0);
        d[0] = plane.w;
        d[1] = plane.h;
        d[2] = plane.w;
        d[3] = plane.h;
        d[5] = sx;
        d[6] = sy;
        this.dispatch(op, plane, plane, out, plane.w, plane.h);
        this.release(plane);
        return out;
    }
    copy(plane) {
        if (!plane)
            return null;
        const out = this.plane(plane.w, plane.h, plane.left, plane.top, plane.level);
        const d = this.paramData;
        d.fill(0);
        d[2] = plane.w;
        d[3] = plane.h;
        this.dispatch(OP_COPY_PLANE, plane, plane, out, plane.w, plane.h);
        return out;
    }
    // One pass of a per-pixel operation from `plane` into a new plane of dw x dh. `plane` is
    // released.
    pass(op, plane, dw, dh, n = 0, coeff = null) {
        const out = this.plane(dw, dh, plane.left, plane.top, plane.level);
        const d = this.paramData;
        d.fill(0);
        d[0] = plane.w;
        d[1] = plane.h;
        d[2] = dw;
        d[3] = dh;
        d[4] = n;
        if (coeff)
            for (let i = 0; i < 8; i++)
                d[16 + i] = coeff[i];
        // an expand pass makes two outputs per invocation
        const gx = op === OP_EXPAND_HORZ ? dw >> 1 : dw;
        const gy = op === OP_EXPAND_VERT ? dh >> 1 : dh;
        this.dispatch(op, plane, plane, out, gx, gy);
        this.release(plane);
        return out;
    }
    // Records a pass of `gx` x `gy` invocations that reads `first` and `second`, in `paramData`
    dispatch(op, first, second, dst, gx, gy) {
        const r = this.recordCount;
        if (r === MAX_RECORDS)
            throw FULL;
        const level = Math.max(first.level, second.level) + 1;
        if (level >= MAX_LEVELS)
            throw new Error('a filter job has too many passes');
        const d = this.paramData;
        d[PARAM_FIRST] = first.off;
        d[PARAM_SECOND] = second.off;
        d[PARAM_DEST] = dst.off;
        this.records.set(d, r * RECORD_INTS);
        this.recordOp[r] = op;
        this.recordLevel[r] = level;
        this.recordGx[r] = gx;
        this.recordGy[r] = gy;
        dst.level = level;
        if (level > first.readLevel)
            first.readLevel = level;
        if (level > second.readLevel)
            second.readLevel = level;
        this.recordCount = r + 1;
    }
    async finishReadback(r) {
        if (!r)
            return null;
        await r.buffer.mapAsync(MAP_READ);
        const pixels = Uint8Array.from(new Int32Array(r.buffer.getMappedRange().slice(0)));
        r.buffer.unmap();
        r.buffer.destroy();
        return { pixels, w: r.w, h: r.h };
    }
}
