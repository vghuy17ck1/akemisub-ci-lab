// The mask filters of ass_bitmap.c next to the blur on the GPU: ass_fix_outline and ass_shift_bitmap
// as WebGPU compute passes on int32 storage. Both are integer arithmetic, so the output is meant
// to match `BitmapFilter.fixOutline` and `BitmapFilter.shiftBitmap` byte for byte.
const SHADER = `
struct P { aw: i32, ah: i32, al: i32, at: i32, bw: i32, bh: i32, bl: i32, bt: i32, sx: i32, sy: i32, a: i32, b: i32 }
@group(0) @binding(0) var<storage, read> first: array<i32>;
@group(0) @binding(1) var<storage, read> second: array<i32>;
@group(0) @binding(2) var<storage, read_write> dst: array<i32>;
@group(0) @binding(3) var<uniform> p: P;

// first is the fill, second the border: the border keeps what the fill does not cover
@compute @workgroup_size(8, 8) fn fixOutline(@builtin(global_invocation_id) g: vec3<u32>) {
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.bw || y >= p.bh) { return; }
  let ov = second[y * p.bw + x];
  let gx = p.bl + x - p.al;
  let gy = p.bt + y - p.at;
  var r = ov;
  if (gx >= 0 && gy >= 0 && gx < p.aw && gy < p.ah) {
    let gv = first[gy * p.aw + gx];
    r = select(0, ov - (gv >> 1u), ov > gv);
  }
  dst[y * p.bw + x] = r;
}

// One column moves a share of its value to the next: out[x] = v[x] - (v[x] * s >> 6) + (v[x - 1] * s >> 6)
// The last column keeps all of its own value, the first gets nothing, and bytes wrap at 256.
@compute @workgroup_size(8, 8) fn shiftHorz(@builtin(global_invocation_id) g: vec3<u32>) {
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.aw || y >= p.ah) { return; }
  let v = first[y * p.aw + x];
  var r = v;
  if (x < p.aw - 1) { r -= (v * p.sx) >> 6u; }
  if (x > 0) { r += (first[y * p.aw + x - 1] * p.sx) >> 6u; }
  dst[y * p.aw + x] = r & 255;
}
@compute @workgroup_size(8, 8) fn shiftVert(@builtin(global_invocation_id) g: vec3<u32>) {
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.aw || y >= p.ah) { return; }
  let v = first[y * p.aw + x];
  var r = v;
  if (y < p.ah - 1) { r -= (v * p.sy) >> 6u; }
  if (y > 0) { r += (first[(y - 1) * p.aw + x] * p.sy) >> 6u; }
  dst[y * p.aw + x] = r & 255;
}
`;
// The values of GPUBufferUsage and GPUMapMode, which the DOM types leave out
const SHADER_STAGE_COMPUTE = 4;
const BUFFER_MAP_READ = 1;
const BUFFER_COPY_SRC = 4;
const BUFFER_COPY_DST = 8;
const BUFFER_UNIFORM = 64;
const BUFFER_STORAGE = 128;
const MAP_READ = 1;
export class WebGpuFilters {
    device;
    layout;
    fixOutlinePipeline;
    shiftHorzPipeline;
    shiftVertPipeline;
    constructor(device) {
        this.device = device;
        const module = device.createShaderModule({ code: SHADER });
        // an explicit layout, since an automatic one leaves out the bindings an entry point does not use
        this.layout = device.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: SHADER_STAGE_COMPUTE, buffer: { type: 'read-only-storage' } },
                { binding: 1, visibility: SHADER_STAGE_COMPUTE, buffer: { type: 'read-only-storage' } },
                { binding: 2, visibility: SHADER_STAGE_COMPUTE, buffer: { type: 'storage' } },
                { binding: 3, visibility: SHADER_STAGE_COMPUTE, buffer: { type: 'uniform' } },
            ],
        });
        const layout = device.createPipelineLayout({ bindGroupLayouts: [this.layout] });
        const make = (entryPoint) => device.createComputePipeline({ layout, compute: { module, entryPoint } });
        this.fixOutlinePipeline = make('fixOutline');
        this.shiftHorzPipeline = make('shiftHorz');
        this.shiftVertPipeline = make('shiftVert');
    }
    /** ass_fix_outline on the border mask `o`, given the fill mask `g`. Returns the new border. */
    async fixOutline(g, o) {
        if (g.w === 0 || g.h === 0 || o.w === 0 || o.h === 0)
            return o.pixels.slice();
        const params = new Int32Array([g.w, g.h, g.left, g.top, o.w, o.h, o.left, o.top, 0, 0, 0, 0]);
        return this.run([this.fixOutlinePipeline], g.pixels, o.pixels, params, o.w, o.h, o.w, o.h);
    }
    /** ass_shift_bitmap: moves a mask by a fraction of a pixel, in 26.6 units (0 to 63 each). */
    async shift(m, shiftX, shiftY) {
        if (m.w === 0 || m.h === 0)
            return m.pixels.slice();
        const params = new Int32Array([m.w, m.h, 0, 0, 0, 0, 0, 0, shiftX, shiftY, 0, 0]);
        const passes = [];
        if (shiftX)
            passes.push(this.shiftHorzPipeline);
        if (shiftY)
            passes.push(this.shiftVertPipeline);
        if (passes.length === 0)
            return m.pixels.slice();
        return this.run(passes, m.pixels, m.pixels, params, m.w, m.h, m.w, m.h);
    }
    // Runs the passes in order. A pass reads the first buffer and writes the second, and the next
    // pass reads what the last one wrote. `second` is the extra input of fixOutline.
    async run(passes, first, second, params, outW, outH, groupsW, groupsH) {
        const device = this.device;
        const storage = BUFFER_STORAGE | BUFFER_COPY_SRC | BUFFER_COPY_DST;
        const size = (n) => Math.max(4, n * 4);
        const input = device.createBuffer({ size: size(first.length), usage: storage });
        const extra = device.createBuffer({ size: size(second.length), usage: storage });
        const ping = device.createBuffer({ size: size(outW * outH), usage: storage });
        const pong = device.createBuffer({ size: size(outW * outH), usage: storage });
        const uniform = device.createBuffer({ size: 48, usage: BUFFER_UNIFORM | BUFFER_COPY_DST });
        device.queue.writeBuffer(input, 0, Int32Array.from(first));
        device.queue.writeBuffer(extra, 0, Int32Array.from(second));
        device.queue.writeBuffer(uniform, 0, params);
        const encoder = device.createCommandEncoder();
        let source = input;
        let target = ping;
        passes.forEach((pipeline, i) => {
            const group = device.createBindGroup({
                layout: this.layout,
                entries: [
                    { binding: 0, resource: { buffer: source } },
                    { binding: 1, resource: { buffer: extra } },
                    { binding: 2, resource: { buffer: target } },
                    { binding: 3, resource: { buffer: uniform } },
                ],
            });
            const pass = encoder.beginComputePass();
            pass.setPipeline(pipeline);
            pass.setBindGroup(0, group);
            pass.dispatchWorkgroups(Math.ceil(groupsW / 8), Math.ceil(groupsH / 8));
            pass.end();
            source = target;
            target = i % 2 === 0 ? pong : ping;
        });
        const bytes = outW * outH * 4;
        const read = device.createBuffer({ size: bytes, usage: BUFFER_MAP_READ | BUFFER_COPY_DST });
        encoder.copyBufferToBuffer(source, 0, read, 0, bytes);
        device.queue.submit([encoder.finish()]);
        await read.mapAsync(MAP_READ);
        const out = Uint8Array.from(new Int32Array(read.getMappedRange().slice(0)));
        read.unmap();
        for (const b of [input, extra, ping, pong, uniform, read])
            b.destroy();
        return out;
    }
}
