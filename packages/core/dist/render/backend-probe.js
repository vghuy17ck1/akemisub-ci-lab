// Finds out which tiers the worker can draw with. Probing runs on a scratch canvas, because a
// canvas keeps the first context type it is asked for and the real one must stay free.
import { AkemiSubError } from '../errors/akemisub-error.js';
import { BackendType } from './frame-payload.js';
/** Best tier first. `auto` walks this list. */
export const BACKEND_ORDER = [
    BackendType.WebGPU,
    BackendType.WebGL2,
    BackendType.WebGL1,
    BackendType.Canvas2D,
];
export function browserProbeEnv() {
    const nav = globalThis.navigator;
    return {
        gpu: nav?.gpu,
        scratchCanvas: () => {
            if (typeof OffscreenCanvas !== 'undefined')
                return new OffscreenCanvas(1, 1);
            if (typeof document !== 'undefined')
                return document.createElement('canvas');
            return null;
        },
    };
}
/** Returns null when the tier can be used, or the reason it cannot. */
export async function probeBackend(type, env = browserProbeEnv()) {
    return (await probeTier(type, env)).unavailable;
}
export async function probeTier(type, env = browserProbeEnv()) {
    const scratch = env.scratchCanvas();
    if (!scratch)
        return { unavailable: 'no canvas' };
    switch (type) {
        case BackendType.WebGPU: {
            if (!env.gpu)
                return { unavailable: 'no WebGPU' };
            let adapter;
            try {
                adapter = await env.gpu.requestAdapter();
            }
            catch {
                return { unavailable: 'the WebGPU adapter request failed' };
            }
            if (!adapter)
                return { unavailable: 'no WebGPU adapter' };
            const context = scratch.getContext('webgpu');
            return context
                ? { unavailable: null, adapter }
                : { unavailable: 'the canvas has no WebGPU context' };
        }
        case BackendType.WebGL2:
            return { unavailable: probeContext(scratch, 'webgl2') };
        case BackendType.WebGL1:
            return { unavailable: probeContext(scratch, 'webgl') };
        case BackendType.Canvas2D:
            return { unavailable: scratch.getContext('2d') ? null : 'the canvas has no 2D context' };
    }
}
function probeContext(scratch, id) {
    const gl = scratch.getContext(id);
    if (!gl)
        return `the canvas has no ${id} context`;
    // browsers cap the live contexts, so give this one back
    gl.getExtension?.('WEBGL_lose_context')?.loseContext();
    return null;
}
/** The tiers to try for a `backend` option. A named tier is tried alone. */
export function backendCandidates(request) {
    if (request === 'auto')
        return BACKEND_ORDER;
    if (!BACKEND_ORDER.includes(request)) {
        throw new AkemiSubError('invalid-argument', `unknown backend ${String(request)}`, {
            details: { backend: request },
        });
    }
    return [request];
}
