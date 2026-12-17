export declare class GlProgram {
    readonly program: WebGLProgram;
    private readonly gl;
    private readonly vertex;
    private readonly fragment;
    private checked;
    /** `attributes` get the locations 0, 1 and so on, which then need no query. */
    constructor(gl: WebGLRenderingContext | WebGL2RenderingContext, vertexSource: string, fragmentSource: string, attributes: readonly string[]);
    /** Throws with the driver's log when the program did not build. Waits for the build. */
    check(): void;
}
