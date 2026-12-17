import { type ProbeEnv } from './backend-probe.js';
import { BackendType } from './frame-payload.js';
import type { RenderCanvas, RenderDevice } from './render-device.js';
/**
 * Starts the device of one tier on the canvas. Rejects when it cannot. The WebGPU tier gets the
 * adapter its probe found.
 */
export type DeviceFactory = (canvas: RenderCanvas, adapter?: unknown) => Promise<RenderDevice>;
export interface RenderDeviceChoice {
    readonly device: RenderDevice;
    /** Why each better tier was passed over, best tier first. Empty when the first one worked. */
    readonly skipped: readonly string[];
}
export interface RenderDeviceOptions {
    /** Tiers with a device. Default: the tiers built into the package. */
    readonly factories?: Partial<Record<BackendType, DeviceFactory>>;
    readonly probeEnv?: ProbeEnv;
    /** Tiers not to try, for the tier that follows a lost one. Not used for a named tier. */
    readonly exclude?: readonly BackendType[];
    /** How long a lost WebGL context may take to come back. Default 3 s. */
    readonly restoreTimeoutMs?: number;
}
/**
 * Rejects with `invalid-argument` for an unknown tier and with `not-supported` when no tried tier
 * works. A named tier that does not work is an error, not a fall back to another tier.
 */
export declare function createRenderDevice(canvas: RenderCanvas, request: 'auto' | BackendType, options?: RenderDeviceOptions): Promise<RenderDeviceChoice>;
