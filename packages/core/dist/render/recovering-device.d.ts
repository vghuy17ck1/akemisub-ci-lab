import { BackendType } from './frame-payload.js';
import type { FramePlan } from './frame-plan.js';
import type { RenderCanvas, RenderDevice } from './render-device.js';
/** How long a lost WebGL context may take to come back before the tier is given up. */
export declare const RESTORE_TIMEOUT_MS = 3000;
export declare class RecoveringDevice implements RenderDevice {
    readonly backend: BackendType;
    private device;
    private readonly canvas;
    private readonly remake;
    private readonly restoreTimeoutMs;
    private plan;
    private matrix;
    private width;
    private height;
    private recovering;
    private closed;
    private lostCallback;
    private filterCallback;
    private filters;
    constructor(canvas: RenderCanvas, device: RenderDevice, remake: () => Promise<RenderDevice>, restoreTimeoutMs?: number);
    get drawsOwners(): boolean;
    /** The device that draws now. It is a new one after a recovery. */
    get current(): RenderDevice;
    resize(width: number, height: number): void;
    present(plan: FramePlan, matrix?: readonly number[]): void;
    clear(): void;
    ready(): boolean;
    whenWarm(): Promise<void>;
    whenReady(limitMs: number): Promise<boolean>;
    onLost(callback: (reason: string, permanent?: boolean) => void): void;
    onFilterFailure(callback: (reason: string) => void): void;
    prepareFilters(): void;
    destroy(): void;
    private watch;
    private recover;
    private waitForRestore;
}
