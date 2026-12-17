// Counters of one renderer, updated in place so reading them allocates nothing per frame.
/** Work done by one frame, or by all frames since the renderer was made. */
export class FrameCounters {
    frames = 0;
    /** Events active at the frame time. */
    activeEvents = 0;
    /** Events drawn from their kept images without laying them out again. */
    replayedEvents = 0;
    composite = { hits: 0, misses: 0 };
    bitmap = { hits: 0, misses: 0 };
    outline = { hits: 0, misses: 0 };
    /** Runs shaped from kept glyphs (hits) and by the shaper (misses). */
    shape = { hits: 0, misses: 0 };
    // A double stored in an object field is boxed on the heap, so the time lives in a typed array.
    time = new Float64Array(1);
    get renderMs() {
        return this.time[0];
    }
    set renderMs(value) {
        this.time[0] = value;
    }
    /** Sets the render time to the time since `start[0]`, with no number boxed on the way. @frameLoop */
    setRenderMsSince(start) {
        this.time[0] = performance.now() - start[0];
    }
    /** @frameLoop */
    addFrame(last) {
        this.frames++;
        this.time[0] = this.time[0] + last.time[0];
        this.activeEvents += last.activeEvents;
        this.replayedEvents += last.replayedEvents;
        this.composite.hits += last.composite.hits;
        this.composite.misses += last.composite.misses;
        this.bitmap.hits += last.bitmap.hits;
        this.bitmap.misses += last.bitmap.misses;
        this.outline.hits += last.outline.hits;
        this.outline.misses += last.outline.misses;
        this.shape.hits += last.shape.hits;
        this.shape.misses += last.shape.misses;
    }
}
export function newRendererStats() {
    return {
        last: new FrameCounters(),
        total: new FrameCounters(),
        caches: {
            compositeBytes: 0,
            compositeMaxBytes: 0,
            bitmapBytes: 0,
            bitmapMaxBytes: 0,
            outlineEntries: 0,
            outlineMaxEntries: 0,
        },
    };
}
/** Adds the frame in `last` to `total`. @frameLoop */
export function addToTotal(stats) {
    stats.total.addFrame(stats.last);
}
