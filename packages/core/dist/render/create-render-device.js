// Picks the best tier that works on the worker's canvas (spec 01 section 3). A tier is used when
// its probe passes and its device starts. Otherwise the next one is tried.
import { AkemiSubError } from '../errors/akemisub-error.js';
import { backendCandidates, probeTier } from './backend-probe.js';
import { Canvas2dDevice } from './canvas2d-device.js';
import { BackendType } from './frame-payload.js';
import { WebGl1Device } from './gpu/webgl1-device.js';
import { WebGl2Device } from './gpu/webgl2-device.js';
import { RecoveringDevice } from './recovering-device.js';
// The WebGPU tier is a quarter of the renderer's code, loaded when it is asked for
const loadWebGpu = () => import('./gpu/webgpu-device.js');
// A canvas keeps the first context type it is given. A device that fails after it got its context
// leaves the canvas unusable for the next tier, so the probe has to catch what it can before.
const FACTORIES = {
    [BackendType.WebGPU]: async (canvas, adapter) => {
        const { createWebGpuDevice } = await loadWebGpu();
        return createWebGpuDevice(canvas, {}, adapter);
    },
    [BackendType.WebGL2]: (canvas) => Promise.resolve(new WebGl2Device(canvas)),
    [BackendType.WebGL1]: (canvas) => Promise.resolve(new WebGl1Device(canvas)),
    [BackendType.Canvas2D]: (canvas) => Promise.resolve(new Canvas2dDevice(canvas)),
};
function isGlTier(type) {
    return type === BackendType.WebGL2 || type === BackendType.WebGL1;
}
/**
 * Rejects with `invalid-argument` for an unknown tier and with `not-supported` when no tried tier
 * works. A named tier that does not work is an error, not a fall back to another tier.
 */
export async function createRenderDevice(canvas, request, options = {}) {
    const factories = options.factories ?? FACTORIES;
    const skipped = [];
    const exclude = request === 'auto' ? (options.exclude ?? []) : [];
    for (const type of backendCandidates(request)) {
        if (exclude.includes(type))
            continue;
        const factory = factories[type];
        if (!factory) {
            skipped.push(`${type}: not built yet`);
            continue;
        }
        // The GL factories fail with the same reason when the canvas has no context, so they skip the
        // probe and its scratch context
        // fetched while the adapter is asked for
        if (type === BackendType.WebGPU && !options.factories)
            void loadWebGpu().catch(() => { });
        const probe = isGlTier(type) ? undefined : await probeTier(type, options.probeEnv);
        if (probe?.unavailable) {
            skipped.push(`${type}: ${probe.unavailable}`);
            continue;
        }
        try {
            const device = await factory(canvas, probe?.adapter);
            // a 2D context is not lost
            if (type === BackendType.Canvas2D)
                return { device, skipped };
            return {
                device: new RecoveringDevice(canvas, device, () => factory(canvas), options.restoreTimeoutMs),
                skipped,
            };
        }
        catch (error) {
            skipped.push(`${type}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    throw new AkemiSubError('not-supported', `no render backend works (${skipped.join('; ')})`, {
        details: { request, skipped },
    });
}
