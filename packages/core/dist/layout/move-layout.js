// An event whose only time dependent tag is \move has the same glyphs at every time, only its
// position moves. Its glyphs are kept from just before they are placed, and a frame only places
// them again.
import { evaluateMovePosition } from '../ass/tags/evaluator.js';
import { ASS_OVERRIDE_BIT_SELECTIVE_FONT_SCALE } from '../ass/tags/style-override.js';
import { OP_DRAWING, OP_GLYPH, TAG_FADE, TAG_K, TAG_KF, TAG_KO, TAG_KT, TAG_MOVE, TAG_POS, TAG_T, } from '../ass/tags/tag-table.js';
import { EFF_NONE } from '../ass/tags/tokenizer.js';
import { EventLayoutArena } from './arena.js';
import { layoutEvent, layoutText, placeEventImages } from './layout-event.js';
class KeptMove {
    arena;
    // glyph positions as the text layout made them, before they became screen positions
    textX;
    textY;
    glyphs;
    constructor(arena) {
        this.arena = arena;
        this.textX = arena.posX.slice(0, arena.totalGlyphs);
        this.textY = arena.posY.slice(0, arena.totalGlyphs);
        this.glyphs = arena.capacity;
    }
}
export class MoveLayouts {
    // Most glyphs that events hold in arenas of their own, at about 430 bytes each.
    static OWN_GLYPHS = 20_000;
    static UNSCANNED = -2;
    /** Turn off to lay every event out in full, to compare. */
    enabled = true;
    program;
    // the op of the \move that sets the position, -1 when the event is anything else, or UNSCANNED
    moveOp;
    capacity;
    lastFrame;
    kept;
    keptEvents = [];
    ownGlyphs = 0;
    frame = 0;
    // The event whose glyphs the shared arena holds, -1 when another event used it since.
    sharedEvent = -1;
    sharedX = new Int32Array(0);
    sharedY = new Int32Array(0);
    constructor(program) {
        this.program = program;
        const count = program.eventCount;
        this.moveOp = new Int32Array(count).fill(MoveLayouts.UNSCANNED);
        this.capacity = new Int32Array(count);
        this.lastFrame = new Int32Array(count).fill(-2);
        this.kept = new Array(count).fill(null);
    }
    /** Starts a frame. An event laid out in two frames in a row gets kept. @frameLoop */
    beginFrame() {
        this.frame++;
    }
    /** Lets go of the own arenas of events that were not laid out in this frame. @frameLoop */
    endFrame() {
        let n = 0;
        for (let i = 0; i < this.keptEvents.length; i++) {
            const ev = this.keptEvents[i];
            if (this.lastFrame[ev] === this.frame) {
                this.keptEvents[n++] = ev;
                continue;
            }
            this.ownGlyphs -= this.kept[ev].glyphs;
            this.kept[ev] = null;
        }
        this.keptEvents.length = n;
    }
    /** Forgets every kept event, for a change of frame size, fonts or caches. */
    clear() {
        this.kept.fill(null);
        this.keptEvents.length = 0;
        this.ownGlyphs = 0;
        this.sharedEvent = -1;
    }
    /** Forgets what was read from the events too, for a track whose events changed. */
    reset() {
        this.clear();
        this.moveOp.fill(MoveLayouts.UNSCANNED);
        this.lastFrame.fill(-2);
    }
    /** Number of events that are kept, in an arena of their own or in the shared one. */
    get keptCount() {
        return this.keptEvents.length + (this.sharedEvent >= 0 ? 1 : 0);
    }
    /**
     * Like `layoutEvent`, but returns the arena that holds the event, `shared` or its own, or null
     * when there is nothing to render.
     *
     * @frameLoop
     */
    layout(ctx, scale, ev, timeMs, shared, out) {
        let op = this.moveOp[ev];
        if (op === MoveLayouts.UNSCANNED) {
            this.scan(ev);
            op = this.moveOp[ev];
        }
        if (op < 0 || !this.enabled)
            return this.layoutShared(ctx, scale, ev, timeMs, shared, out);
        const seenBefore = this.lastFrame[ev] === this.frame - 1;
        this.lastFrame[ev] = this.frame;
        const own = this.kept[ev];
        if (own) {
            this.place(ctx, scale, ev, op, timeMs, own.arena, own.textX, own.textY, out);
            return own.arena;
        }
        if (this.sharedEvent === ev) {
            this.place(ctx, scale, ev, op, timeMs, shared, this.sharedX, this.sharedY, out);
            return shared;
        }
        if (!seenBefore)
            return this.layoutShared(ctx, scale, ev, timeMs, shared, out);
        const need = this.capacity[ev];
        if (this.ownGlyphs + need > MoveLayouts.OWN_GLYPHS) {
            return this.keepShared(ctx, scale, ev, timeMs, shared, out);
        }
        // frame-loop-ignore: made once for an event that stays on screen
        const arena = new EventLayoutArena(need);
        if (!layoutText(ctx, scale, ev, timeMs, arena))
            return null;
        // frame-loop-ignore: as above
        const kept = new KeptMove(arena);
        // a cluster can need more glyphs than the text has characters, and then the arena grew
        if (this.ownGlyphs + kept.glyphs <= MoveLayouts.OWN_GLYPHS) {
            this.kept[ev] = kept;
            this.ownGlyphs += kept.glyphs;
            // frame-loop-ignore: as above
            this.keptEvents.push(ev);
        }
        placeEventImages(ctx, scale, ev, arena, out);
        return arena;
    }
    /** @frameLoop */
    layoutShared(ctx, scale, ev, timeMs, shared, out) {
        // cleared first, since a layout that fails leaves the arena changed too
        this.sharedEvent = -1;
        return layoutEvent(ctx, scale, ev, timeMs, shared, out) ? shared : null;
    }
    // A large event is kept in the shared arena, as long as no other event is laid out in it.
    /** @frameLoop */
    keepShared(ctx, scale, ev, timeMs, shared, out) {
        this.sharedEvent = -1;
        if (!layoutText(ctx, scale, ev, timeMs, shared))
            return null;
        const n = shared.totalGlyphs;
        if (this.sharedX.length < n) {
            // frame-loop-ignore: grows to the largest kept event
            this.sharedX = new Int32Array(n);
            // frame-loop-ignore: as above
            this.sharedY = new Int32Array(n);
        }
        for (let i = 0; i < n; i++) {
            this.sharedX[i] = shared.posX[i];
            this.sharedY[i] = shared.posY[i];
        }
        this.sharedEvent = ev;
        placeEventImages(ctx, scale, ev, shared, out);
        return shared;
    }
    // Everything before the position was laid out already, so only the position is new.
    /** @frameLoop */
    place(ctx, scale, ev, op, timeMs, a, textX, textY, out) {
        const state = a.evalBuf;
        evaluateMovePosition(this.program, op, ev, timeMs, state);
        scale.initEventScales(state.explicit, !state.explicit || !(this.program.selectiveOverrides & ASS_OVERRIDE_BIT_SELECTIVE_FONT_SCALE));
        // placing turned the glyph positions into screen positions
        const n = a.totalGlyphs;
        for (let i = 0; i < n; i++) {
            a.posX[i] = textX[i];
            a.posY[i] = textY[i];
        }
        placeEventImages(ctx, scale, ev, a, out);
    }
    // The first tag that gives the event a position decides, as in the evaluator.
    /** @frameLoop */
    scan(ev) {
        const program = this.program;
        this.moveOp[ev] = -1;
        // frame-loop-ignore: tokenizes the event the first time it is drawn
        program.ensureEvent(ev);
        if (program.eventEffectKind[ev] !== EFF_NONE)
            return;
        const ops = program.opChunks[program.eventOpChunk[ev]];
        let move = -1;
        let positioned = false;
        let glyphs = 0;
        for (let ip = program.eventOpStart[ev]; ip < program.eventOpEnd[ev]; ip++) {
            const code = ops.opCode[ip];
            if (code === OP_GLYPH || code === OP_DRAWING) {
                glyphs++;
            }
            else if (code === TAG_MOVE || code === TAG_POS) {
                if (positioned)
                    continue;
                positioned = true;
                if (code === TAG_MOVE)
                    move = ip;
            }
            else if (code === TAG_T ||
                code === TAG_FADE ||
                code === TAG_K ||
                code === TAG_KF ||
                code === TAG_KO ||
                code === TAG_KT) {
                return;
            }
        }
        if (move < 0)
            return;
        this.moveOp[ev] = move;
        this.capacity[ev] = Math.max(glyphs, 1);
    }
}
