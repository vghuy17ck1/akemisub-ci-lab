// Which events a helper has, and in which of its slots.
import { packEvents } from '../ass/slot-track.js';
export class HelperSlots {
    // the text a helper holds, past which its slots are emptied
    static MAX_CHARS = 8 << 20;
    capacity;
    slotOf = new Map();
    chars = 0;
    constructor(capacity) {
        this.capacity = capacity;
    }
    /** What a helper needs to draw `events[0, count)`. `count` is at most `capacity`. */
    take(renderer, events, count) {
        const { slotOf } = this;
        const { track } = renderer;
        const length = (ev) => track.strings.get(track.events.textId[ev]).length;
        let fresh = 0;
        let chars = 0;
        for (let i = 0; i < count; i++) {
            const ev = events[i];
            if (slotOf.has(ev))
                continue;
            fresh++;
            chars += length(ev);
        }
        // a frame's events are all placed after a reset, so none of them is dropped
        const reset = slotOf.size + fresh > this.capacity ||
            (slotOf.size > 0 && this.chars + chars > HelperSlots.MAX_CHARS);
        if (reset) {
            slotOf.clear();
            this.chars = 0;
        }
        const slots = new Int32Array(count);
        const languages = new Uint8Array(count);
        const added = [];
        const places = [];
        for (let i = 0; i < count; i++) {
            const ev = events[i];
            let slot = slotOf.get(ev);
            if (slot === undefined) {
                slot = slotOf.size;
                slotOf.set(ev, slot);
                this.chars += length(ev);
                added.push(ev);
                places.push(slot);
            }
            slots[i] = slot;
            languages[i] = renderer.languageOf(ev);
        }
        return { slots, languages, added: packEvents(track, added, places), reset };
    }
}
