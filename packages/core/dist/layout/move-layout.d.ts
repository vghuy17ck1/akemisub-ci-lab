import { type AssTagProgram } from '../ass/tags/tokenizer.js';
import { EventLayoutArena } from './arena.js';
import { type LayoutContext } from './layout-event.js';
import type { EventPlacement } from './placement.js';
import type { FrameScaleState } from './scale.js';
export declare class MoveLayouts {
    private static readonly OWN_GLYPHS;
    private static readonly UNSCANNED;
    /** Turn off to lay every event out in full, to compare. */
    enabled: boolean;
    private readonly program;
    private readonly moveOp;
    private readonly capacity;
    private readonly lastFrame;
    private readonly kept;
    private readonly keptEvents;
    private ownGlyphs;
    private frame;
    private sharedEvent;
    private sharedX;
    private sharedY;
    constructor(program: AssTagProgram);
    /** Starts a frame. An event laid out in two frames in a row gets kept. @frameLoop */
    beginFrame(): void;
    /** Lets go of the own arenas of events that were not laid out in this frame. @frameLoop */
    endFrame(): void;
    /** Forgets every kept event, for a change of frame size, fonts or caches. */
    clear(): void;
    /** Forgets what was read from the events too, for a track whose events changed. */
    reset(): void;
    /** Number of events that are kept, in an arena of their own or in the shared one. */
    get keptCount(): number;
    /**
     * Like `layoutEvent`, but returns the arena that holds the event, `shared` or its own, or null
     * when there is nothing to render.
     *
     * @frameLoop
     */
    layout(ctx: LayoutContext, scale: FrameScaleState, ev: number, timeMs: number, shared: EventLayoutArena, out: EventPlacement): EventLayoutArena | null;
    /** @frameLoop */
    private layoutShared;
    /** @frameLoop */
    private keepShared;
    /** @frameLoop */
    private place;
    /** @frameLoop */
    private scan;
}
