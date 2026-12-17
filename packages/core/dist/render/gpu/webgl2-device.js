// The WebGL2 tier. Masks go into an R8 texture array, every mask is one instance of a quad, and
// the blend is premultiplied alpha, so a frame is a few draws. Quads and atlas are MIT code, see
// THIRD_PARTY_NOTICES.md.
import { BackendType } from '../frame-payload.js';
import { GlProgram } from './gl-program.js';
import { arrayAtlasOptions } from './gpu-atlas.js';
import { GpuBatcher, INSTANCE_INTS } from './gpu-batcher.js';
const VERTEX_SHADER = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 u_size;
in ivec4 a_rect;
in ivec4 a_atlas;
out vec2 v_local;
flat out ivec3 v_atlas;
flat out vec4 v_color;
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 size = vec2(a_rect.zw);
  vec2 pos = vec2(a_rect.xy) + corner * size;
  vec2 clip = pos / u_size * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_local = corner * size;
  v_atlas = a_atlas.xyz;
  uint c = uint(a_atlas.w);
  v_color = vec4(float((c >> 24) & 255u), float((c >> 16) & 255u), float((c >> 8) & 255u), float(c & 255u)) / 255.0;
}
`;
// The atlas layers are split over textures of `chunkLayers` layers, one per texture unit
const MAX_CHUNKS = 8;
function fragmentShader(chunkLayers) {
    return `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DArray;
uniform sampler2DArray u_atlas0;
uniform sampler2DArray u_atlas1;
uniform sampler2DArray u_atlas2;
uniform sampler2DArray u_atlas3;
uniform sampler2DArray u_atlas4;
uniform sampler2DArray u_atlas5;
uniform sampler2DArray u_atlas6;
uniform sampler2DArray u_atlas7;
in vec2 v_local;
flat in ivec3 v_atlas;
flat in vec4 v_color;
out vec4 fragColor;
void main() {
  int c = v_atlas.z / ${chunkLayers};
  ivec3 p = ivec3(v_atlas.xy + ivec2(v_local), v_atlas.z - c * ${chunkLayers});
  float cover;
  if (c == 0) cover = texelFetch(u_atlas0, p, 0).r;
  else if (c == 1) cover = texelFetch(u_atlas1, p, 0).r;
  else if (c == 2) cover = texelFetch(u_atlas2, p, 0).r;
  else if (c == 3) cover = texelFetch(u_atlas3, p, 0).r;
  else if (c == 4) cover = texelFetch(u_atlas4, p, 0).r;
  else if (c == 5) cover = texelFetch(u_atlas5, p, 0).r;
  else if (c == 6) cover = texelFetch(u_atlas6, p, 0).r;
  else cover = texelFetch(u_atlas7, p, 0).r;
  // the alpha byte of a libass color is transparency
  float a = cover * (1.0 - v_color.a);
  fragColor = vec4(v_color.rgb * a, a);
}
`;
}
const INSTANCE_BYTES = INSTANCE_INTS * 4;
// locations of a_rect and a_atlas
// over this a mask costs more to copy into a joined image than a call of its own does
const JOIN_MAX_PIXELS = 1024;
const ATTRIBUTES = ['a_rect', 'a_atlas'];
export class WebGl2Device {
    backend = BackendType.WebGL2;
    canvas;
    gl;
    program;
    built = false; // the program is checked, in use and has its uniforms
    vao;
    instanceBuffer;
    batcher;
    uSize = null;
    copyBuffer;
    // A new texture is zero filled, which keeps the GPU busy for tens of ms at 100 MB, so the atlas
    // grows by chunks and a chunk holds at most `chunkLayers` layers.
    chunkLayers;
    chunks = [];
    chunkDepth = new Int32Array(MAX_CHUNKS);
    // bound to the units of chunks not made yet
    emptyChunk;
    activeUnit = 0;
    // Fences of the frames the GPU may still be drawing, oldest first. One frame may wait behind
    // the one being drawn, so a fence that reports late does not make the worker drop frames.
    fence = null;
    nextFence = null;
    instanceBytes = 0;
    // the UNPACK_ROW_LENGTH the context holds, so unchanged strides skip the call
    rowLength = 0;
    // masks of one shelf copied side by side for one upload
    staging = new Uint8Array(0);
    width = 1;
    height = 1;
    lost = false;
    lostCallback;
    onContextLost = (event) => {
        event.preventDefault();
        this.lost = true;
        this.lostCallback?.('the WebGL2 context was lost');
    };
    /** Throws when the canvas has no WebGL2 context. Shaders that do not build lose it later. */
    constructor(canvas, limits = {}) {
        this.canvas = canvas;
        const gl = canvas.getContext('webgl2', {
            alpha: true,
            premultipliedAlpha: true,
            antialias: false,
            depth: false,
            stencil: false,
            preserveDrawingBuffer: false,
        });
        if (!gl)
            throw new Error('the canvas has no webgl2 context');
        this.gl = gl;
        canvas.addEventListener('webglcontextlost', this.onContextLost);
        this.batcher = new GpuBatcher(arrayAtlasOptions(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS), limits));
        const layers = this.batcher.atlas.scratchPages + this.batcher.atlas.maxPages;
        this.chunkLayers = Math.ceil(layers / MAX_CHUNKS);
        this.program = new GlProgram(gl, VERTEX_SHADER, fragmentShader(this.chunkLayers), ATTRIBUTES);
        this.emptyChunk = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.emptyChunk);
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R8, 1, 1, 1);
        for (let c = 0; c < MAX_CHUNKS; c++) {
            gl.activeTexture(gl.TEXTURE0 + c);
            gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.emptyChunk);
            this.chunks.push(null);
        }
        this.instanceBuffer = gl.createBuffer();
        this.vao = gl.createVertexArray();
        gl.bindVertexArray(this.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuffer);
        const rect = ATTRIBUTES.indexOf('a_rect');
        const atlas = ATTRIBUTES.indexOf('a_atlas');
        gl.enableVertexAttribArray(rect);
        gl.vertexAttribIPointer(rect, 4, gl.INT, INSTANCE_BYTES, 0);
        gl.vertexAttribDivisor(rect, 1);
        gl.enableVertexAttribArray(atlas);
        gl.vertexAttribIPointer(atlas, 4, gl.INT, INSTANCE_BYTES, 16);
        gl.vertexAttribDivisor(atlas, 1);
        this.copyBuffer = gl.createFramebuffer();
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.clearColor(0, 0, 0, 0);
        gl.activeTexture(gl.TEXTURE0);
        this.activeUnit = 0;
    }
    /** Atlas counters since creation. */
    get atlasStats() {
        return this.batcher.stats;
    }
    resize(width, height) {
        this.canvas.width = width;
        this.canvas.height = height;
        this.width = width;
        this.height = height;
        if (this.lost)
            return;
        this.gl.viewport(0, 0, width, height);
        if (this.built)
            this.gl.uniform2f(this.uSize, width, height);
    }
    // Fences are checked without waiting. Busy means two frames are still unfinished.
    ready() {
        if (this.lost)
            return true;
        const gl = this.gl;
        while (this.fence && gl.clientWaitSync(this.fence, 0, 0) !== gl.TIMEOUT_EXPIRED) {
            gl.deleteSync(this.fence);
            this.fence = this.nextFence;
            this.nextFence = null;
        }
        return !this.nextFence;
    }
    // Fences are polled every 1 ms: clientWaitSync cannot block here, and the page thread may be ours.
    async whenReady(limitMs) {
        const start = performance.now();
        while (!this.ready()) {
            if (performance.now() - start > limitMs)
                return false;
            await new Promise((resolve) => setTimeout(resolve, 1));
        }
        return true;
    }
    present(plan, matrix) {
        if (this.lost || (!this.built && !this.use()))
            return;
        const gl = this.gl;
        gl.clear(gl.COLOR_BUFFER_BIT);
        const batcher = this.batcher;
        batcher.begin(plan, this.width, this.height, matrix);
        while (batcher.next()) {
            this.upload();
            this.draw();
        }
        if (this.rowLength !== 0) {
            gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
            this.rowLength = 0;
        }
        const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (!this.fence) {
            this.fence = fence;
        }
        else {
            if (this.nextFence)
                gl.deleteSync(this.nextFence);
            this.nextFence = fence;
        }
        // hand the commands to the browser before the task ends
        gl.flush();
    }
    clear() {
        if (this.lost)
            return;
        this.gl.clear(this.gl.COLOR_BUFFER_BIT);
        this.gl.flush();
    }
    onLost(callback) {
        this.lostCallback = callback;
    }
    destroy() {
        this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
        const gl = this.gl;
        for (const chunk of this.chunks)
            if (chunk)
                gl.deleteTexture(chunk);
        gl.deleteTexture(this.emptyChunk);
        if (this.fence)
            gl.deleteSync(this.fence);
        if (this.nextFence)
            gl.deleteSync(this.nextFence);
        gl.deleteFramebuffer(this.copyBuffer);
        gl.deleteBuffer(this.instanceBuffer);
        gl.deleteVertexArray(this.vao);
        gl.deleteProgram(this.program.program);
        // a lost context may be restored for the next device, so it is not lost again
        if (!this.lost)
            gl.getExtension('WEBGL_lose_context')?.loseContext();
        this.chunks.fill(null);
    }
    // False, and the device is lost for good, when the shaders did not build
    use() {
        const gl = this.gl;
        const { program } = this.program;
        try {
            this.program.check();
        }
        catch (error) {
            this.lost = true;
            const { message } = error;
            // after the work that drew: the answer to it must reach the page first
            setTimeout(() => this.lostCallback?.(message, true));
            return false;
        }
        gl.useProgram(program);
        this.uSize = gl.getUniformLocation(program, 'u_size');
        gl.uniform2f(this.uSize, this.width, this.height);
        for (let c = 0; c < MAX_CHUNKS; c++) {
            gl.uniform1i(gl.getUniformLocation(program, `u_atlas${c}`), c);
        }
        this.built = true;
        return true;
    }
    // Makes the chunk of `layer` the active texture, grown to hold it, and returns the layer in it.
    // A chunk doubles its layers up to `chunkLayers`, and its persistent layers are copied over.
    chunkLayer(layer) {
        const gl = this.gl;
        const c = Math.floor(layer / this.chunkLayers);
        const local = layer - c * this.chunkLayers;
        if (c !== this.activeUnit) {
            gl.activeTexture(gl.TEXTURE0 + c);
            this.activeUnit = c;
        }
        const old = this.chunks[c] ?? null;
        const oldDepth = this.chunkDepth[c];
        if (old && local < oldDepth)
            return local;
        const depth = Math.min(this.chunkLayers, Math.max(local + 1, 2 * oldDepth));
        const size = this.batcher.atlas.pageSize;
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R8, size, size, depth);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (old) {
            // scratch layers too: a chunk can grow after this batch uploaded to them
            gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.copyBuffer);
            for (let l = 0; l < oldDepth; l++) {
                gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, old, 0, l);
                gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, l, 0, 0, size, size);
            }
            gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
            gl.deleteTexture(old);
        }
        this.chunks[c] = texture;
        this.chunkDepth[c] = depth;
        return local;
    }
    // Small masks placed side by side on one atlas shelf go up as one rectangle, since each call has
    // a fixed cost in both processes. The rows under a shorter mask are free shelf space.
    upload() {
        const b = this.batcher;
        const n = b.uploadCount;
        let k = 0;
        while (k < n) {
            const page = b.upPage[k];
            const y = b.upY[k];
            let w = b.upW[k];
            let h = b.upH[k];
            let j = k + 1;
            const join = w * h <= JOIN_MAX_PIXELS;
            while (join &&
                j < n &&
                b.upW[j] * b.upH[j] <= JOIN_MAX_PIXELS &&
                b.upPage[j] === page &&
                b.upY[j] === y &&
                b.upX[j] === b.upX[k] + w) {
                w += b.upW[j];
                h = Math.max(h, b.upH[j]);
                j++;
            }
            if (j === k + 1) {
                this.texUpload(page, b.upX[k], y, w, h, b.upBuffer[k], b.upOffset[k], b.upStride[k]);
            }
            else {
                this.texUpload(page, b.upX[k], y, w, h, this.stageRun(k, j, w, h), 0, w);
            }
            k = j;
        }
    }
    // Copies the masks of uploads `from` to `to` into one `w` x `h` image.
    stageRun(from, to, w, h) {
        const b = this.batcher;
        // frame-loop-ignore: grows only when a run is bigger than any earlier one
        if (this.staging.length < w * h)
            this.growStaging(w * h);
        const out = this.staging;
        let left = 0;
        for (let k = from; k < to; k++) {
            const src = b.upBuffer[k];
            const stride = b.upStride[k];
            const mw = b.upW[k];
            const mh = b.upH[k];
            let s = b.upOffset[k];
            let d = left;
            for (let row = 0; row < mh; row++) {
                for (let x = 0; x < mw; x++)
                    out[d + x] = src[s + x];
                s += stride;
                d += w;
            }
            left += mw;
        }
        return out;
    }
    growStaging(bytes) {
        this.staging = new Uint8Array(Math.max(bytes, 2 * this.staging.length));
    }
    texUpload(page, x, y, w, h, pixels, offset, stride) {
        const gl = this.gl;
        const layer = this.chunkLayer(page);
        if (stride !== this.rowLength) {
            gl.pixelStorei(gl.UNPACK_ROW_LENGTH, stride);
            this.rowLength = stride;
        }
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, x, y, layer, w, h, 1, gl.RED, gl.UNSIGNED_BYTE, pixels, offset);
    }
    draw() {
        const gl = this.gl;
        const b = this.batcher;
        gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuffer);
        if (b.instances.byteLength > this.instanceBytes) {
            gl.bufferData(gl.ARRAY_BUFFER, b.instances.byteLength, gl.DYNAMIC_DRAW);
            this.instanceBytes = b.instances.byteLength;
        }
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, b.instances, 0, b.count * INSTANCE_INTS);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b.count);
    }
}
