import { EventCost } from './event-cost.js';
// media time of one frame at 24000/1001 fps
const FRAME_MS = 1001 / 24;
// a frame this far over a budget of one thread's time is heavy
const HEAVY_FRAME_MS = 33;
// a track whose peak frame is under this is light
const LIGHT_PEAK_MS = 20;
// frames of a track that last longer are not swept
const MAX_FRAMES = 1 << 22;
// the clock is read after this many events or frames
const CLOCK_EVERY = 64;
export class CostPass {
    renderer;
    cost;
    // the change of the predicted cost at each frame, summed in the sweep
    diff = new Float64Array(1 << 12);
    nextEvent = 0;
    nextFrame = 0;
    sum = 0;
    peak = 0;
    heavyFrames = 0;
    warmCost = 0;
    /** True once every event and frame has been seen. */
    done = false;
    /** Set when `done`: no frame is costly enough to share. */
    light = true;
    /** Set when `done`: media time of the costliest frame that is a fit source for a warm draw, -1 for none. */
    warmMs = -1;
    constructor(renderer) {
        this.renderer = renderer;
        this.cost = new EventCost(renderer.track, renderer.config().height);
    }
    /** Works for about `sliceMs`. True when the pass is done. */
    step(sliceMs, warmCapMs) {
        if (this.done)
            return true;
        const began = performance.now();
        const events = this.renderer.track.events;
        const count = events.count;
        while (this.nextEvent < count) {
            this.addEvent(this.nextEvent++);
            if (this.nextEvent % CLOCK_EVERY === 0 && performance.now() - began >= sliceMs)
                return false;
        }
        const frames = this.diff.length;
        while (this.nextFrame < frames) {
            this.sweepFrame(this.nextFrame++, warmCapMs);
            if (this.nextFrame % CLOCK_EVERY === 0 && performance.now() - began >= sliceMs)
                return false;
        }
        this.light = this.peak < LIGHT_PEAK_MS || this.heavyFrames === 0;
        this.done = true;
        return true;
    }
    addEvent(ev) {
        const record = this.renderer.track.events.getRecord(ev);
        const first = Math.ceil(record.Start / FRAME_MS);
        const end = Math.min(Math.ceil((record.Start + record.Duration) / FRAME_MS), MAX_FRAMES - 1);
        if (end <= first)
            return;
        const ms = this.cost.estimate(ev);
        if (end >= this.diff.length)
            this.growTo(end + 1);
        this.diff[first] = this.diff[first] + ms;
        this.diff[end] = this.diff[end] - ms;
    }
    growTo(frames) {
        let length = this.diff.length;
        while (length < frames)
            length *= 2;
        const bigger = new Float64Array(length);
        bigger.set(this.diff);
        this.diff = bigger;
    }
    sweepFrame(frame, warmCapMs) {
        this.sum += this.diff[frame];
        // the running sum drifts a little from adding and taking away the same costs
        if (this.sum < 1e-9)
            this.sum = 0;
        const sum = this.sum;
        if (sum > this.peak)
            this.peak = sum;
        if (sum > HEAVY_FRAME_MS)
            this.heavyFrames++;
        if (sum > this.warmCost && sum <= warmCapMs) {
            this.warmCost = sum;
            this.warmMs = frame * FRAME_MS;
        }
    }
}
