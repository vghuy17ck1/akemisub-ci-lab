// Decides when frames are heavy enough to share their events with helpers.
export class EventGate {
    static DEFAULT_MS = 6;
    // frames in a row, so one new line on screen does not start the helpers
    static HEAVY_FRAMES = 2;
    static CALM_FRAMES = 12;
    /** Opens over this many milliseconds a frame, and closes under half of it. */
    budgetMs = EventGate.DEFAULT_MS;
    open = false;
    run = 0;
    /** Takes what the last frame would cost one thread. @frameLoop */
    add(ms) {
        const past = this.open ? ms < this.budgetMs / 2 : ms > this.budgetMs;
        this.run = past ? this.run + 1 : 0;
        if (this.run < (this.open ? EventGate.CALM_FRAMES : EventGate.HEAVY_FRAMES))
            return;
        this.open = !this.open;
        this.run = 0;
    }
    /** For a frame that is clearly heavy before it is drawn. */
    openNow() {
        this.open = true;
        this.run = 0;
    }
    reset() {
        this.open = false;
        this.run = 0;
    }
}
