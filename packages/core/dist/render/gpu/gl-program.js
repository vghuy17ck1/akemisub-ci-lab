// Builds a WebGL program without waiting for the GPU process, which compiles it while the track
// loads. The result is checked at the first use. The shader logs are read only when the link fails.
export class GlProgram {
    program;
    gl;
    vertex;
    fragment;
    checked = false;
    /** `attributes` get the locations 0, 1 and so on, which then need no query. */
    constructor(gl, vertexSource, fragmentSource, attributes) {
        this.gl = gl;
        this.vertex = makeShader(gl, gl.VERTEX_SHADER, vertexSource);
        this.fragment = makeShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
        this.program = gl.createProgram();
        gl.attachShader(this.program, this.vertex);
        gl.attachShader(this.program, this.fragment);
        for (const [location, name] of attributes.entries()) {
            gl.bindAttribLocation(this.program, location, name);
        }
        gl.linkProgram(this.program);
    }
    /** Throws with the driver's log when the program did not build. Waits for the build. */
    check() {
        if (this.checked)
            return;
        const { gl, program, vertex, fragment } = this;
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            const failure = shaderFailure(gl, vertex) ?? shaderFailure(gl, fragment);
            const log = gl.getProgramInfoLog(program);
            gl.deleteShader(vertex);
            gl.deleteShader(fragment);
            gl.deleteProgram(program);
            throw new Error(failure ?? `could not link the shader program: ${log}`);
        }
        gl.deleteShader(vertex);
        gl.deleteShader(fragment);
        this.checked = true;
    }
}
function makeShader(gl, type, source) {
    const shader = gl.createShader(type);
    if (!shader)
        throw new Error('could not create a shader');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
}
// The message for a shader that did not compile, or null when it did
function shaderFailure(gl, shader) {
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        return null;
    return `could not compile a shader: ${gl.getShaderInfoLog(shader)}`;
}
