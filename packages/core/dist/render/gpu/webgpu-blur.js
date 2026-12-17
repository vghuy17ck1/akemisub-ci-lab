// The libass blur on the GPU: ass_gaussian_blur (ass_blur.c, c/c_blur.c, c/blur_template.h) and the
// \be box blur (ass_bitmap.c) as WebGPU compute passes. Every pass is integer arithmetic on int32
// storage with the int16 wraps of libass, so the output is meant to match the CPU path byte for
// byte. The pass layout and shaders follow the blur spike in spikes/blur/. The coefficients come
// from the CPU `GaussianBlur.method`, so both paths use the same method for a radius.
import { BlurMethod, GaussianBlur } from '../../raster/blur.js';
const SHADER = `
struct P { sw: i32, sh: i32, dw: i32, dh: i32, n: i32, a: i32, b: i32, c: i32, coeff: array<vec4<i32>, 2> }
@group(0) @binding(0) var<storage, read> src: array<i32>;
@group(0) @binding(1) var<storage, read_write> dst: array<i32>;
@group(0) @binding(2) var<uniform> p: P;

fn at(x: i32, y: i32) -> i32 {
  if (x < 0 || y < 0 || x >= p.sw || y >= p.sh) { return 0; }
  return src[y * p.sw + x];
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

@compute @workgroup_size(8, 8) fn unpack(@builtin(global_invocation_id) g: vec3<u32>) {
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.dw || y >= p.dh) { return; }
  let s = at(x, y);
  dst[y * p.dw + x] = i16w(u16(((s << 7u) | (s >> 1u)) + 1) >> 1u);
}
@compute @workgroup_size(8, 8) fn pack(@builtin(global_invocation_id) g: vec3<u32>) {
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.dw || y >= p.dh) { return; }
  let v = at(x, y);
  var d = 8;
  if ((y & 1) == 1) { d = select(56, 24, (x & 1) == 1); } else { d = select(8, 40, (x & 1) == 1); }
  dst[y * p.dw + x] = (u16(v - (v >> 8u) + d) >> 6u) & 0xff;
}
@compute @workgroup_size(8, 8) fn shrinkHorz(@builtin(global_invocation_id) g: vec3<u32>) {
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.dw || y >= p.dh) { return; }
  let b = 2 * x - 4;
  dst[y * p.dw + x] = shrinkf(at(b, y), at(b + 1, y), at(b + 2, y), at(b + 3, y), at(b + 4, y), at(b + 5, y));
}
@compute @workgroup_size(8, 8) fn shrinkVert(@builtin(global_invocation_id) g: vec3<u32>) {
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.dw || y >= p.dh) { return; }
  let b = 2 * y - 4;
  dst[y * p.dw + x] = shrinkf(at(x, b), at(x, b + 1), at(x, b + 2), at(x, b + 3), at(x, b + 4), at(x, b + 5));
}
@compute @workgroup_size(8, 8) fn expandHorz(@builtin(global_invocation_id) g: vec3<u32>) {
  let i = i32(g.x); let y = i32(g.y);
  if (2 * i >= p.dw || y >= p.dh) { return; }
  let r = expandf(at(i - 2, y), at(i - 1, y), at(i, y));
  dst[y * p.dw + 2 * i] = r.x;
  dst[y * p.dw + 2 * i + 1] = r.y;
}
@compute @workgroup_size(8, 8) fn expandVert(@builtin(global_invocation_id) g: vec3<u32>) {
  let x = i32(g.x); let i = i32(g.y);
  if (x >= p.dw || 2 * i >= p.dh) { return; }
  let r = expandf(at(x, i - 2), at(x, i - 1), at(x, i));
  dst[2 * i * p.dw + x] = r.x;
  dst[(2 * i + 1) * p.dw + x] = r.y;
}
@compute @workgroup_size(8, 8) fn blurHorz(@builtin(global_invocation_id) g: vec3<u32>) {
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.dw || y >= p.dh) { return; }
  let c = at(x - p.n, y);
  var acc = 0x8000;
  for (var i = p.n; i > 0; i--) {
    acc += i16w(at(x - p.n - i, y) - c) * cf(i - 1) + i16w(at(x - p.n + i, y) - c) * cf(i - 1);
  }
  dst[y * p.dw + x] = i16w(c + (acc >> 16u));
}
@compute @workgroup_size(8, 8) fn blurVert(@builtin(global_invocation_id) g: vec3<u32>) {
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.dw || y >= p.dh) { return; }
  let c = at(x, y - p.n);
  var acc = 0x8000;
  for (var i = p.n; i > 0; i--) {
    acc += i16w(at(x, y - p.n - i) - c) * cf(i - 1) + i16w(at(x, y - p.n + i) - c) * cf(i - 1);
  }
  dst[y * p.dw + x] = i16w(c + (acc >> 16u));
}
@compute @workgroup_size(8, 8) fn bePre(@builtin(global_invocation_id) g: vec3<u32>) {
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.dw || y >= p.dh) { return; }
  dst[y * p.dw + x] = ((at(x, y) >> 1u) + 1) >> 1u;
}
@compute @workgroup_size(8, 8) fn bePost(@builtin(global_invocation_id) g: vec3<u32>) {
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.dw || y >= p.dh) { return; }
  let v = at(x, y);
  dst[y * p.dw + x] = (v << 2u) - select(0, 1, v > 32);
}
@compute @workgroup_size(8, 8) fn beKernel(@builtin(global_invocation_id) g: vec3<u32>) {
  let x = i32(g.x); let y = i32(g.y);
  if (x >= p.dw || y >= p.dh) { return; }
  dst[y * p.dw + x] = u16(boxRow(x, y - 1) + 2 * boxRow(x, y) + boxRow(x, y + 1)) >> 4u;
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
];
// The values of GPUBufferUsage and GPUMapMode, which the DOM types leave out
const BUFFER_MAP_READ = 1;
const BUFFER_COPY_SRC = 4;
const BUFFER_COPY_DST = 8;
const BUFFER_UNIFORM = 64;
const BUFFER_STORAGE = 128;
const MAP_READ = 1;
export class WebGpuBlur {
    device;
    pipelines = new Map();
    gaussian = new GaussianBlur();
    methodX = new BlurMethod();
    methodY = new BlurMethod();
    constructor(device) {
        this.device = device;
        const module = device.createShaderModule({ code: SHADER });
        for (const op of OPS) {
            this.pipelines.set(op, device.createComputePipeline({
                layout: 'auto',
                compute: { module, entryPoint: op },
            }));
        }
    }
    /**
     * Blurs a mask like `BitmapFilter.synthBlur`: the Gaussian when `r2x` or `r2y` is above 0.001,
     * then `be` passes of the box blur. Reads the result back, which only the gate test needs.
     */
    async blur(pixels, w, h, stride, r2x, r2y, be) {
        const steps = [];
        let growX = 0;
        let growY = 0;
        if (r2x > 0.001 || r2y > 0.001) {
            const bx = this.methodX;
            const by = this.methodY;
            this.gaussian.method(bx, r2x);
            this.gaussian.method(by, r2y);
            steps.push({ op: 'unpack', n: 0, coeff: null });
            for (let i = 0; i < by.level; i++)
                steps.push({ op: 'shrinkVert', n: 0, coeff: null });
            for (let i = 0; i < bx.level; i++)
                steps.push({ op: 'shrinkHorz', n: 0, coeff: null });
            steps.push({ op: 'blurHorz', n: bx.radius, coeff: bx.coeff.slice() });
            steps.push({ op: 'blurVert', n: by.radius, coeff: by.coeff.slice() });
            for (let i = 0; i < bx.level; i++)
                steps.push({ op: 'expandHorz', n: 0, coeff: null });
            for (let i = 0; i < by.level; i++)
                steps.push({ op: 'expandVert', n: 0, coeff: null });
            steps.push({ op: 'pack', n: 0, coeff: null });
            growX = ((bx.radius + 4) << bx.level) - 4;
            growY = ((by.radius + 4) << by.level) - 4;
        }
        if (be > 0) {
            let n = be - 1;
            if (n > 0) {
                steps.push({ op: 'bePre', n: 0, coeff: null });
                for (; n > 0; n--)
                    steps.push({ op: 'beKernel', n: 0, coeff: null });
                steps.push({ op: 'bePost', n: 0, coeff: null });
            }
            steps.push({ op: 'beKernel', n: 0, coeff: null });
        }
        if (steps.length === 0) {
            return { pixels: WebGpuBlur.tight(pixels, w, h, stride), w, h, growX, growY };
        }
        return this.run(steps, pixels, w, h, stride, growX, growY);
    }
    static tight(pixels, w, h, stride) {
        const out = new Uint8Array(w * h);
        for (let y = 0; y < h; y++)
            out.set(pixels.subarray(y * stride, y * stride + w), y * w);
        return out;
    }
    async run(steps, pixels, w0, h0, stride, growX, growY) {
        const device = this.device;
        // sizes of every step's output, and the largest plane for the two buffers
        const dims = [];
        let w = w0;
        let h = h0;
        let maxPixels = w * h;
        for (const s of steps) {
            const [dw, dh] = WebGpuBlur.outputSize(s, w, h);
            dims.push({ sw: w, sh: h, dw, dh });
            w = dw;
            h = dh;
            maxPixels = Math.max(maxPixels, w * h);
        }
        const usage = BUFFER_STORAGE | BUFFER_COPY_SRC | BUFFER_COPY_DST;
        const buffers = [
            device.createBuffer({ size: maxPixels * 4, usage }),
            device.createBuffer({ size: maxPixels * 4, usage }),
        ];
        const tight = WebGpuBlur.tight(pixels, w0, h0, stride);
        device.queue.writeBuffer(buffers[0], 0, Int32Array.from(tight));
        const encoder = device.createCommandEncoder();
        const uniforms = [];
        steps.forEach((s, i) => {
            const d = dims[i];
            const u = new Int32Array(16);
            u.set([d.sw, d.sh, d.dw, d.dh, s.n]);
            if (s.coeff)
                u.set(s.coeff, 8);
            const uniform = device.createBuffer({ size: 64, usage: BUFFER_UNIFORM | BUFFER_COPY_DST });
            device.queue.writeBuffer(uniform, 0, u);
            uniforms.push(uniform);
            const pipeline = this.pipelines.get(s.op);
            const group = device.createBindGroup({
                layout: pipeline.getBindGroupLayout(0),
                entries: [
                    { binding: 0, resource: { buffer: buffers[i & 1] } },
                    { binding: 1, resource: { buffer: buffers[(i + 1) & 1] } },
                    { binding: 2, resource: { buffer: uniform } },
                ],
            });
            const pass = encoder.beginComputePass();
            pass.setPipeline(pipeline);
            pass.setBindGroup(0, group);
            // expand passes write two outputs per invocation
            const gx = s.op === 'expandHorz' ? d.dw >> 1 : d.dw;
            const gy = s.op === 'expandVert' ? d.dh >> 1 : d.dh;
            pass.dispatchWorkgroups(Math.ceil(gx / 8), Math.ceil(gy / 8));
            pass.end();
        });
        const last = dims[dims.length - 1];
        const bytes = last.dw * last.dh * 4;
        const read = device.createBuffer({ size: bytes, usage: BUFFER_MAP_READ | BUFFER_COPY_DST });
        encoder.copyBufferToBuffer(buffers[steps.length & 1], 0, read, 0, bytes);
        device.queue.submit([encoder.finish()]);
        await read.mapAsync(MAP_READ);
        const out = Uint8Array.from(new Int32Array(read.getMappedRange().slice(0)));
        read.unmap();
        for (const b of [...buffers, ...uniforms, read])
            b.destroy();
        return { pixels: out, w: last.dw, h: last.dh, growX, growY };
    }
    static outputSize(s, w, h) {
        switch (s.op) {
            case 'shrinkHorz':
                return [(w + 5) >> 1, h];
            case 'shrinkVert':
                return [w, (h + 5) >> 1];
            case 'expandHorz':
                return [2 * w + 4, h];
            case 'expandVert':
                return [w, 2 * h + 4];
            case 'blurHorz':
                return [w + 2 * s.n, h];
            case 'blurVert':
                return [w, h + 2 * s.n];
            default:
                return [w, h];
        }
    }
}
