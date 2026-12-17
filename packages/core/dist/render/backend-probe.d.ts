import { BackendType } from './frame-payload.js';
/** Best tier first. `auto` walks this list. */
export declare const BACKEND_ORDER: readonly BackendType[];
interface ScratchContext {
    getExtension?(name: string): {
        loseContext(): void;
    } | null;
}
interface ScratchCanvas {
    getContext(id: string): ScratchContext | null;
}
/** What the probe looks at. Tests pass their own. */
export interface ProbeEnv {
    readonly gpu: {
        requestAdapter(): Promise<unknown>;
    } | undefined;
    readonly scratchCanvas: () => ScratchCanvas | null;
}
export declare function browserProbeEnv(): ProbeEnv;
/** Returns null when the tier can be used, or the reason it cannot. */
export declare function probeBackend(type: BackendType, env?: ProbeEnv): Promise<string | null>;
/** The result of probing a tier. The WebGPU adapter is kept, so the device need not ask again. */
export interface TierProbe {
    readonly unavailable: string | null;
    readonly adapter?: unknown;
}
export declare function probeTier(type: BackendType, env?: ProbeEnv): Promise<TierProbe>;
/** The tiers to try for a `backend` option. A named tier is tried alone. */
export declare function backendCandidates(request: 'auto' | BackendType): readonly BackendType[];
export {};
