/** Last placement of each event, libass ASS_RenderPriv. */
export class CollisionState {
    top;
    left;
    width;
    height;
    renderId;
    usedX0 = new Int32Array(16);
    usedY0 = new Int32Array(16);
    usedX1 = new Int32Array(16);
    usedY1 = new Int32Array(16);
    used = 0;
    /** Bump to forget all placements, as libass does when the frame size or fonts change. */
    currentRenderId = 1;
    constructor(eventCount) {
        this.top = new Int32Array(eventCount);
        this.left = new Int32Array(eventCount);
        this.width = new Int32Array(eventCount);
        this.height = new Int32Array(eventCount);
        this.renderId = new Int32Array(eventCount);
    }
    /**
     * Moves the events of one frame apart. `events[0..count)` are in libass order: by Layer, then
     * ReadOrder.
     *
     * @frameLoop
     */
    fixFrame(events, count) {
        // frame-loop-ignore: grows once to the largest number of events on screen
        if (count > this.usedX0.length)
            this.grow(count);
        let start = 0;
        for (let i = 1; i <= count; i++) {
            if (i === count ||
                events[i].layer !== events[start].layer) {
                this.fixLayer(events, start, i);
                start = i;
            }
        }
    }
    /** @frameLoop */
    fixLayer(events, start, end) {
        this.used = 0;
        // Events placed in an earlier frame keep their place unless it changed or now overlaps.
        for (let i = start; i < end; i++) {
            const e = events[i];
            if (!e.detectCollisions || !e.height || !e.width)
                continue;
            const k = e.eventIndex;
            this.touch(k);
            if (this.height[k] <= 0)
                continue;
            const y0 = this.top[k];
            const y1 = y0 + this.height[k];
            const x0 = this.left[k];
            const x1 = x0 + this.width[k];
            if (this.height[k] !== e.height)
                this.forget(k);
            for (let j = 0; j < this.used; j++) {
                if (this.overlaps(j, x0, y0, x1, y1))
                    this.forget(k);
            }
            if (this.height[k] > 0) {
                this.add(x0, y0, x1, y1);
                this.shift(e, y0 - e.top);
            }
        }
        this.sortUsed();
        for (let i = start; i < end; i++) {
            const e = events[i];
            if (!e.detectCollisions || !e.height || !e.width)
                continue;
            const k = e.eventIndex;
            this.touch(k);
            if (this.height[k] !== 0)
                continue;
            const d = this.fitRect(e.left, e.top, e.left + e.width, e.top + e.height, e.shiftDirection);
            if (d)
                this.shift(e, d);
            this.top[k] = e.top;
            this.height[k] = e.height;
            this.left[k] = e.left;
            this.width[k] = e.width;
        }
    }
    // fit_rect. dir 1 moves down past the boxes below, -1 moves up past the boxes above.
    /** @frameLoop */
    fitRect(x0, y0, x1, y1, dir) {
        let shift = 0;
        if (dir === 1) {
            for (let i = 0; i < this.used; i++) {
                if (this.misses(i, x0, y0 + shift, x1, y1 + shift))
                    continue;
                shift = this.usedY1[i] - y0;
            }
        }
        else {
            for (let i = this.used - 1; i >= 0; i--) {
                if (this.misses(i, x0, y0 + shift, x1, y1 + shift))
                    continue;
                shift = this.usedY0[i] - y1;
            }
        }
        this.add(x0, y0 + shift, x1, y1 + shift);
        this.sortUsed();
        return shift;
    }
    /** @frameLoop */
    misses(i, x0, y0, x1, y1) {
        return (y1 <= this.usedY0[i] ||
            y0 >= this.usedY1[i] ||
            x1 <= this.usedX0[i] ||
            x0 >= this.usedX1[i]);
    }
    // overlap(): the same test with the fixed box first.
    /** @frameLoop */
    overlaps(i, x0, y0, x1, y1) {
        return !(y0 >= this.usedY1[i] ||
            this.usedY0[i] >= y1 ||
            x0 >= this.usedX1[i] ||
            this.usedX0[i] >= x1);
    }
    /** @frameLoop */
    add(x0, y0, x1, y1) {
        const i = this.used++;
        this.usedX0[i] = x0;
        this.usedY0[i] = y0;
        this.usedX1[i] = x1;
        this.usedY1[i] = y1;
    }
    // qsort by y0. Insertion sort keeps equal boxes in insertion order.
    /** @frameLoop */
    sortUsed() {
        for (let i = 1; i < this.used; i++) {
            const x0 = this.usedX0[i];
            const y0 = this.usedY0[i];
            const x1 = this.usedX1[i];
            const y1 = this.usedY1[i];
            let j = i;
            while (j > 0 && this.usedY0[j - 1] > y0) {
                this.usedX0[j] = this.usedX0[j - 1];
                this.usedY0[j] = this.usedY0[j - 1];
                this.usedX1[j] = this.usedX1[j - 1];
                this.usedY1[j] = this.usedY1[j - 1];
                j--;
            }
            this.usedX0[j] = x0;
            this.usedY0[j] = y0;
            this.usedX1[j] = x1;
            this.usedY1[j] = y1;
        }
    }
    // get_render_priv: placements from an older render id are forgotten.
    /** @frameLoop */
    touch(k) {
        if (this.renderId[k] === this.currentRenderId)
            return;
        this.forget(k);
        this.renderId[k] = this.currentRenderId;
    }
    /** @frameLoop */
    forget(k) {
        this.top[k] = 0;
        this.height[k] = 0;
        this.left[k] = 0;
        this.width[k] = 0;
    }
    /** @frameLoop */
    shift(e, d) {
        e.top += d;
        e.shift += d;
    }
    grow(count) {
        let cap = this.usedX0.length;
        while (cap < count)
            cap *= 2;
        // Each event adds one box: kept in place, or placed by fit_rect.
        this.usedX0 = new Int32Array(cap);
        this.usedY0 = new Int32Array(cap);
        this.usedX1 = new Int32Array(cap);
        this.usedY1 = new Int32Array(cap);
    }
}
