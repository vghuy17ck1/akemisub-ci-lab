import type { BackendType } from './frame-payload.js';
import type { FramePlan } from './frame-plan.js';
/** Where finished frames go. The worker draws on its canvas; tests draw into memory. */
export interface FrameSink {
    /** Sets the frame size. The canvas is empty afterwards. */
    resize(width: number, height: number): void;
    /** `matrix` converts the colors to the video's, see `colorConversion`. Identity when unset. */
    present(plan: FramePlan, matrix?: readonly number[]): void;
    clear(): void;
    /**
     * False while the GPU still works on the last frame. The worker then skips a new frame instead
     * of queueing it. A device that cannot tell leaves this out.
     */
    ready?(): boolean;
    /**
     * Resolves true when `ready()` is true, or false after `limitMs`. The wait does not spin: it
     * sleeps until the GPU reports.
     */
    whenReady?(limitMs: number): Promise<boolean>;
    /**
     * Resolves when the device has compiled its pipelines. A first `present` before that blocks the
     * thread for tens of milliseconds, so a caller that can wait first does.
     */
    whenWarm?(): Promise<void>;
    /**
     * True when `present` accepts plans with `owners`: images whose masks the device makes
     * (`FILTER_GPU`). Such a device may need the CPU to make pixels it cannot make itself.
     */
    readonly drawsOwners?: boolean;
    /**
     * Calls `callback` once when the device's filter jobs fail or the device is lost. The device
     * then draws plans with owners from CPU pixels, and the caller should stop making them.
     */
    onFilterFailure?(callback: (reason: string) => void): void;
    /** Plans with owners are coming: start building what filtering them needs. */
    prepareFilters?(): void;
}
export interface RenderDevice extends FrameSink {
    readonly backend: BackendType;
    /**
     * Calls `callback` once when the device cannot draw any more: it lost its context or adapter, or
     * with `permanent`, its shaders did not build and the tier is not worth another try.
     */
    onLost(callback: (reason: string, permanent?: boolean) => void): void;
    /** Frees the GPU resources. The canvas is left to the caller. */
    destroy(): void;
}
export type RenderCanvas = OffscreenCanvas | HTMLCanvasElement;
