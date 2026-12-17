import type { AssCueSkipped } from '../captions/native/ass-to-cues.js';
import type { AkemiSubEventMap } from '../errors/events.js';
import type { KernelReport } from '../kernels/kernel-types.js';
import type { BackendType } from '../render/frame-payload.js';
import type { CueData } from '../worker/protocol.js';
export interface BackendSelectedEvent {
    readonly type: 'backend-selected';
    readonly backend: BackendType;
}
export interface BackendLostEvent {
    readonly type: 'backend-lost';
    readonly backend: BackendType;
    readonly reason: string;
}
/** The backend in use changed. `from` is undefined at the first selection, `to` after a loss with no restart. */
export interface BackendChangeEvent {
    readonly type: 'backendchange';
    readonly from: BackendType | undefined;
    readonly to: BackendType | undefined;
    readonly reason: string;
}
/** Frame requests replaced by newer ones, or skipped for a busy GPU. Sent at most once a second. */
export interface FrameDroppedEvent {
    readonly type: 'frame-dropped';
    /** Dropped since the last report. */
    readonly dropped: number;
    /** Dropped since the engine started. */
    readonly total: number;
}
export interface CueEnterEvent {
    readonly type: 'cueenter';
    readonly cue: CueData;
}
export interface CueExitEvent {
    readonly type: 'cueexit';
    readonly cue: CueData;
}
/** A frame was drawn or found unchanged. */
export interface RenderEvent {
    readonly type: 'render';
    readonly timeMs: number;
    readonly renderMs: number;
    /** False when the canvas already showed this frame. */
    readonly changed: boolean;
    readonly activeEvents: number;
    readonly replayedEvents: number;
}
export interface PerformanceWarningEvent {
    readonly type: 'performancewarning';
    /** `slow-frame` when a frame took longer than `slowFrameMs`, `frames-dropped` when requests were replaced, `recovered` after a run of fast frames. */
    readonly kind: 'slow-frame' | 'frames-dropped' | 'recovered';
    readonly renderMs?: number;
    readonly dropped?: number;
}
/**
 * The native fallback took the selected track, or gave it back. `active` is true while the cues are
 * on the browser's own track in a native presentation. `skipped` counts the ASS events that
 * could not be turned into plain cues, and is null for SRT and WebVTT.
 */
export interface NativeFallbackEvent {
    readonly type: 'native-fallback';
    readonly active: boolean;
    /** `own` for the track made here, `provided` for the one given in the options. */
    readonly source: 'own' | 'provided';
    /** Cues ready for the native track, 0 when no track is selected. */
    readonly cues: number;
    readonly skipped: AssCueSkipped | null;
    /** Cues the browser refused. */
    readonly rejected: number;
}
export interface EngineStats {
    readonly backend: BackendType | undefined;
    readonly framesRequested: number;
    /** Frames drawn on the canvas. */
    readonly framesDrawn: number;
    /** Frames that matched the one already shown, so nothing was drawn. */
    readonly framesUnchanged: number;
    /** Requests replaced by newer ones, and frames skipped because the GPU was still busy. */
    readonly framesDropped: number;
    /** The part of `framesDropped` that was skipped because the GPU was busy. */
    readonly framesGpuBusy: number;
    readonly lastRenderMs: number;
    readonly averageRenderMs: number;
    /** Mean time of the draw call in the worker over the same frames, 0 for a frame not drawn. */
    readonly averagePresentMs: number;
    readonly maxRenderMs: number;
    readonly activeEvents: number;
    readonly replayedEvents: number;
    readonly cacheHits: number;
    readonly cacheMisses: number;
    /**
     * Jobs the raster workers finished, masks and shared events. 0 while the layout worker makes
     * every mask.
     */
    readonly rasterJobs: number;
    readonly workerRestarts: number;
    /** One entry per worker that loaded the kernels. Empty without `wasmKernels`. */
    readonly kernels: readonly KernelReport[];
}
/** Sampled while a listener exists. */
export interface StatsEvent {
    readonly type: 'stats';
    readonly stats: EngineStats;
}
export interface EngineEventMap extends AkemiSubEventMap {
    'backend-selected': BackendSelectedEvent;
    'backend-lost': BackendLostEvent;
    backendchange: BackendChangeEvent;
    'frame-dropped': FrameDroppedEvent;
    cueenter: CueEnterEvent;
    cueexit: CueExitEvent;
    render: RenderEvent;
    performancewarning: PerformanceWarningEvent;
    stats: StatsEvent;
    'native-fallback': NativeFallbackEvent;
}
export type EngineEventType = keyof EngineEventMap;
