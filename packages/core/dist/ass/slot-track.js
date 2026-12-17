// A track with the header of another one and a fixed number of event slots, filled with events as
// they are needed. For helpers that draw events, which then do not parse the script.
import { AssEventArena, AssStringTable, AssStyleArena, AssTrack, } from './model.js';
const INTS = 6;
export function trackHeader(track, slots) {
    const styles = track.styles.toArray();
    return { info: track.info, styles, defaultStyle: track.defaultStyle, slots };
}
export function slotTrack({ info, styles, defaultStyle, slots }) {
    const strings = new AssStringTable();
    const arena = new AssStyleArena(styles.length, strings);
    for (let i = 0; i < styles.length; i++)
        arena.set(i, styles[i]);
    const events = new AssEventArena(slots, strings);
    for (let i = 0; i < slots; i++) {
        events.textId[i] = strings.reserve();
        events.effectId[i] = strings.reserve();
    }
    return new AssTrack({
        info,
        styles: arena,
        events,
        strings,
        fonts: [],
        defaultStyle,
        styleFormat: undefined,
        eventFormat: undefined,
    });
}
/** The events `list` of `track`, to be put in `slots`. */
export function packEvents(track, list, slots) {
    const { events, strings } = track;
    const ints = new Int32Array(list.length * INTS);
    const times = new Float64Array(list.length * 2);
    const texts = [];
    const effects = [];
    for (let i = 0; i < list.length; i++) {
        const ev = list[i];
        ints[i * INTS] = events.readOrder[ev];
        ints[i * INTS + 1] = events.layer[ev];
        ints[i * INTS + 2] = events.style[ev];
        ints[i * INTS + 3] = events.marginL[ev];
        ints[i * INTS + 4] = events.marginR[ev];
        ints[i * INTS + 5] = events.marginV[ev];
        times[i * 2] = events.start[ev];
        times[i * 2 + 1] = events.duration[ev];
        texts.push(strings.get(events.textId[ev]));
        effects.push(strings.get(events.effectId[ev]));
    }
    return { slots: Int32Array.from(slots), ints, times, texts, effects };
}
/** Writes the events into their slots of a `slotTrack`. */
export function fillSlots(track, added) {
    const { events, strings } = track;
    const { slots, ints, times, texts, effects } = added;
    for (let i = 0; i < slots.length; i++) {
        const slot = slots[i];
        events.readOrder[slot] = ints[i * INTS];
        events.layer[slot] = ints[i * INTS + 1];
        events.style[slot] = ints[i * INTS + 2];
        events.marginL[slot] = ints[i * INTS + 3];
        events.marginR[slot] = ints[i * INTS + 4];
        events.marginV[slot] = ints[i * INTS + 5];
        const start = times[i * 2];
        const duration = times[i * 2 + 1];
        events.start[slot] = start;
        events.duration[slot] = duration;
        events.end[slot] = start + duration;
        strings.put(events.textId[slot], texts[i]);
        strings.put(events.effectId[slot], effects[i]);
    }
}
