// The WebGL1 tier. One luminance atlas texture, and every mask is a quad of two triangles in a
// vertex array that is rebuilt for each batch. WebGL1 has no row length for uploads, so masks are
// copied into a tight staging buffer first. This tier grades BAD by design (spec 04 section 4).
import { BackendType } from '../frame-payload.js';
import { GlProgram } from './gl-program.js';
import { GpuBatcher, INSTANCE_INTS } from './gpu-batcher.js';
const VERTEX_SHADER = `
precision highp float;
uniform vec2 u_size;
attribute vec2 a_pos;
attribute vec2 a_uv;
attribute vec4 a_color;
varying vec2 v_uv;
varying vec4 v_color;
void main() {
  vec2 clip = a_pos / u_size * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_uv = a_uv;
  v_color = a_color;
}
`;
const FRAGMENT_SHADER = `
precision highp float;
uniform sampler2D u_atlas;
varying vec2 v_uv;
varying vec4 v_color;
void main() {
  float a = texture2D(u_atlas, v_uv).r * (1.0 - v_color.a);
  gl_FragColor = vec4(v_color.rgb * a, a);
}
`;
const PAGE_SIZE = 2048;
const ATTRIBUTES = ['a_pos', 'a_uv', 'a_color'];
// two triangles of four floats position and texture, and four floats of color
const VERTEX_FLOATS = 8;
const QUAD_FLOATS = 6 * VERTEX_FLOATS;
const VERTEX_BYTES = VERTEX_FLOATS * 4;
// quad corners as two triangles
const CORNER_X = [0, 1, 0, 1, 1, 0];
const CORNER_Y = [0, 0, 1, 0, 1, 1];
export class WebGl1Device {
    backend = BackendType.WebGL1;
    canvas;
    gl;
    program;
    built = false; // the program is checked, in use and has its uniforms
    vertexBuffer;
    atlas;
    batcher;
    uSize = null;
    aPos;
    aUv;
    aColor;
    vertices = new Float32Array(256 * QUAD_FLOATS);
    vertexBytes = 0;
    staging = new Uint8Array(0);
    width = 1;
    height = 1;
    lost = false;
    lostCallback;
    onContextLost = (event) => {
        event.preventDefault();
        this.lost = true;
        this.lostCallback?.('the WebGL context was lost');
    };
    /** Throws when the canvas has no WebGL context. Shaders that do not build lose it later. */
    constructor(canvas) {
        this.canvas = canvas;
        const gl = canvas.getContext('webgl', {
            alpha: true,
            premultipliedAlpha: true,
            antialias: false,
            depth: false,
            stencil: false,
            preserveDrawingBuffer: false,
        });
        if (!gl)
            throw new Error('the canvas has no webgl context');
        this.gl = gl;
        canvas.addEventListener('webglcontextlost', this.onContextLost);
        // one page, so a frame with more masks than fit is drawn in several batches
        this.batcher = new GpuBatcher({
            pageSize: Math.min(PAGE_SIZE, gl.getParameter(gl.MAX_TEXTURE_SIZE)),
            scratchPages: 1,
            maxPages: 0,
        });
        this.program = new GlProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER, ATTRIBUTES);
        this.aPos = ATTRIBUTES.indexOf('a_pos');
        this.aUv = ATTRIBUTES.indexOf('a_uv');
        this.aColor = ATTRIBUTES.indexOf('a_color');
        this.vertexBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
        gl.enableVertexAttribArray(this.aPos);
        gl.enableVertexAttribArray(this.aUv);
        gl.enableVertexAttribArray(this.aColor);
        this.atlas = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.atlas);
        const size = this.batcher.atlas.pageSize;
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, size, size, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.clearColor(0, 0, 0, 0);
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
    /** Blocks until the GPU has finished. WebGL1 has no fences, so this is only for measurements. */
    waitIdle() {
        if (!this.lost)
            this.gl.finish();
    }
    present(plan, matrix) {
        if (this.lost || (!this.built && !this.use()))
            return;
        const gl = this.gl;
        gl.clear(gl.COLOR_BUFFER_BIT);
        const batcher = this.batcher;
        batcher.begin(plan, this.width, this.height, matrix);
        while (batcher.next()) {
            this.upload(plan);
            this.draw();
        }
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
        gl.deleteTexture(this.atlas);
        gl.deleteBuffer(this.vertexBuffer);
        gl.deleteProgram(this.program.program);
        // a lost context may be restored for the next device, so it is not lost again
        if (!this.lost)
            gl.getExtension('WEBGL_lose_context')?.loseContext();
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
        gl.uniform1i(gl.getUniformLocation(program, 'u_atlas'), 0);
        this.built = true;
        return true;
    }
    // Copies each tile into the staging buffer row by row and uploads it.
    upload(plan) {
        const gl = this.gl;
        const b = this.batcher;
        for (let k = 0; k < b.uploadCount; k++) {
            const stride = b.upStride[k];
            const w = b.upW[k];
            const h = b.upH[k];
            // frame-loop-ignore: grows only when a tile is larger than any earlier one
            if (this.staging.length < w * h)
                this.staging = new Uint8Array(w * h);
            const src = b.upBuffer[k];
            const first = b.upOffset[k];
            const staging = this.staging;
            for (let row = 0; row < h; row++) {
                let from = first + row * stride;
                let to = row * w;
                for (let x = 0; x < w; x++)
                    staging[to++] = src[from++];
            }
            gl.texSubImage2D(gl.TEXTURE_2D, 0, b.upX[k], b.upY[k], w, h, gl.LUMINANCE, gl.UNSIGNED_BYTE, staging);
        }
    }
    draw() {
        const gl = this.gl;
        const b = this.batcher;
        // frame-loop-ignore: grows only when a batch has more quads than any earlier one
        if (this.vertices.length < b.count * QUAD_FLOATS)
            this.vertices = new Float32Array(2 * b.count * QUAD_FLOATS);
        const v = this.vertices;
        const size = b.atlas.pageSize;
        let f = 0;
        for (let k = 0; k < b.count; k++) {
            const o = k * INSTANCE_INTS;
            const x = b.instances[o];
            const y = b.instances[o + 1];
            const w = b.instances[o + 2];
            const h = b.instances[o + 3];
            const ax = b.instances[o + 4];
            const ay = b.instances[o + 5];
            const color = b.instances[o + 7] >>> 0;
            const r = (color >>> 24) / 255;
            const g = ((color >>> 16) & 255) / 255;
            const bl = ((color >>> 8) & 255) / 255;
            const a = (color & 255) / 255;
            for (let c = 0; c < 6; c++) {
                const cx = CORNER_X[c];
                const cy = CORNER_Y[c];
                v[f] = x + cx * w;
                v[f + 1] = y + cy * h;
                v[f + 2] = (ax + cx * w) / size;
                v[f + 3] = (ay + cy * h) / size;
                v[f + 4] = r;
                v[f + 5] = g;
                v[f + 6] = bl;
                v[f + 7] = a;
                f += VERTEX_FLOATS;
            }
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
        if (v.byteLength > this.vertexBytes) {
            gl.bufferData(gl.ARRAY_BUFFER, v.byteLength, gl.DYNAMIC_DRAW);
            this.vertexBytes = v.byteLength;
        }
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, v.subarray(0, f));
        gl.vertexAttribPointer(this.aPos, 2, gl.FLOAT, false, VERTEX_BYTES, 0);
        gl.vertexAttribPointer(this.aUv, 2, gl.FLOAT, false, VERTEX_BYTES, 8);
        gl.vertexAttribPointer(this.aColor, 4, gl.FLOAT, false, VERTEX_BYTES, 16);
        gl.drawArrays(gl.TRIANGLES, 0, b.count * 6);
    }
}
