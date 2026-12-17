import type { SlotEvents, TrackHeader } from '../ass/slot-track.js';
import type { FontUpdate } from '../fonts/font-mirror.js';
import type { RendererConfig } from '../render/cpu-renderer.js';
import type { EventBatch } from '../render/event-batch.js';
import type { ClaimBuffers } from './claim-block.js';
import type { SharedEventBuffers } from './shared-events.js';
/** The track a helper draws from now on. */
export interface HelperTrack {
    readonly type: 'track';
    readonly id: number;
    readonly header: TrackHeader;
    readonly tileOrder: 4 | 5;
    readonly config: RendererConfig;
    /** The events of the track in shared memory, when the page shares them. */
    readonly arena?: SharedEventBuffers;
    /** The fonts used so far. With them the helper draws a sample before it answers. */
    readonly warmUp?: FontUpdate;
}
/** The app's shaper, or null for none. */
export interface HelperShaper {
    readonly type: 'shaper';
    readonly id: number;
    readonly module: string | null;
    readonly options: object | undefined;
}
export interface HelperDraw {
    readonly type: 'draw';
    readonly id: number;
    readonly timeMs: number;
    /** The slots of the events to draw. */
    readonly slots: Int32Array;
    /** The fallback language of each of them. */
    readonly languages: Uint8Array;
    /** Events the helper does not have yet. */
    readonly added: SlotEvents;
    /** Set when every slot is emptied first. */
    readonly reset: boolean;
    readonly fonts: FontUpdate;
    /** Set when the settings changed since the last message. */
    readonly config: RendererConfig | undefined;
    /** Masks the layout worker dropped. */
    readonly dropped: Int32Array;
}
/** The block a helper claims the units of a frame from. */
export interface HelperClaims {
    readonly frame: number;
    /** This helper's queue. */
    readonly party: number;
    /** Set when the block was made again since the last message. */
    readonly block: ClaimBuffers | undefined;
}
/** Asks a helper to claim and draw units of a frame, whose events are in the shared arena. */
export interface HelperDrawShared {
    readonly type: 'draw-shared';
    readonly id: number;
    readonly timeMs: number;
    /** The generation of the arena the events are in. */
    readonly generation: number;
    /** Set when the arena was made again since the last message. */
    readonly arena: SharedEventBuffers | undefined;
    readonly claims: HelperClaims;
    readonly fonts: FontUpdate;
    readonly config: RendererConfig | undefined;
    readonly dropped: Int32Array;
}
/** Drops the track, for one that was unloaded. */
export interface HelperUnload {
    readonly type: 'unload';
    readonly id: number;
}
export type HelperRequest = HelperTrack | HelperShaper | HelperDraw | HelperDrawShared | HelperUnload;
export type HelperReply = {
    readonly type: 'done';
    readonly id: number;
    /** The warm-up update did not apply, so the sender has to send its fonts again. */
    readonly fontsLost?: boolean;
} | {
    readonly type: 'drawn';
    readonly id: number;
    readonly batch: EventBatch;
    /** For claimed units: the position in the frame's list of each event of the batch. */
    readonly positions?: Int32Array;
};
