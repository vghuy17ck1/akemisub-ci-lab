export declare const BackendType: {
    readonly WebGPU: "webgpu";
    readonly WebGL2: "webgl2";
    readonly WebGL1: "webgl1";
    readonly Canvas2D: "canvas2d";
};
export type BackendType = (typeof BackendType)[keyof typeof BackendType];
export interface RenderFramePayload {
    timeMs: number;
    /** Device pixel size of the canvas backing store. */
    frameWidth: number;
    frameHeight: number;
    /** Video storage size, used as libass LayoutRes fallback. */
    storageWidth: number;
    storageHeight: number;
    /** 3x3 color matrix plus offset, identity when unknown. */
    colorMatrix: Float32Array;
}
