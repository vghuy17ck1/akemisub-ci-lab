import { AkemiSubError } from '../errors/akemisub-error.js';
/** Read order, layer, style and the three margins of an event, as in a slot. */
const INTS = 6;
/** Offset and length in bytes of the text, then of the effect. */
const SPANS = 4;
/** Characters encoded or decoded at once, so the scratch buffers stay small. */
const CHUNK_CHARS = 1 << 14;
const MAX_BYTES = 1 << 30;
function isolated() {
    const scope = globalThis;
    return typeof SharedArrayBuffer === 'function' && scope.crossOriginIsolated === true;
}
/** True when the page can share memory between its workers. */
export const sharedEventsAvailable = isolated;
/** The events of the frames drawn lately, written by the layout worker. */
export class SharedEventArena {
    /** The bytes of text an arena holds, until a frame has more. */
    static DEFAULT_BYTES = 16 << 20;
    static nextId = 1;
    capacity;
    buffers;
    /** Changes when the events are dropped. Parties drop what they read from an older one. */
    generation = 1;
    /** Times the events were dropped to make room. */
    resets = 0;
    ints;
    times;
    spans;
    bytes;
    used = 0;
    count = 0;
    slotOf = new Map();
    encoder = new TextEncoder();
    scratch = new Uint8Array(3 * CHUNK_CHARS);
    /** The bytes of text and effect of every event of the track, counted up to `most`. */
    static textBytes({ events, strings }, most) {
        let bytes = 0;
        for (let ev = 0; ev < events.count && bytes < most; ev++) {
            bytes += SharedEventArena.utf8Length(strings.get(events.textId[ev]));
            bytes += SharedEventArena.utf8Length(strings.get(events.effectId[ev]));
        }
        return bytes;
    }
    static utf8Length(text) {
        let bytes = 0;
        for (let i = 0; i < text.length; i++) {
            const c = text.charCodeAt(i);
            // each half of a surrogate pair counts two
            bytes += c < 0x80 ? 1 : c < 0x800 || (c & 0xf800) === 0xd800 ? 2 : 3;
        }
        return bytes;
    }
    constructor(capacity, bytes = SharedEventArena.DEFAULT_BYTES) {
        this.capacity = capacity;
        this.buffers = SharedEventArena.allocate(capacity, bytes);
        ({ ints: this.ints, times: this.times, spans: this.spans, bytes: this.bytes } = this.views());
    }
    static allocate(capacity, bytes) {
        return {
            id: SharedEventArena.nextId++,
            ints: new SharedArrayBuffer(capacity * INTS * 4),
            times: new SharedArrayBuffer(capacity * 2 * 8),
            spans: new SharedArrayBuffer(capacity * SPANS * 4),
            bytes: new SharedArrayBuffer(bytes),
        };
    }
    views() {
        const b = this.buffers;
        return {
            ints: new Int32Array(b.ints),
            times: new Float64Array(b.times),
            spans: new Int32Array(b.spans),
            bytes: new Uint8Array(b.bytes),
        };
    }
    /** The bytes of text the arena can hold. */
    get byteCapacity() {
        return this.bytes.length;
    }
    /** Events in the arena now. */
    get size() {
        return this.count;
    }
    /**
     * Puts the events of one frame in the arena and gives their slots. Every list is placed in the
     * same generation: when they do not fit, the arena is emptied first (or made bigger, for one
     * event bigger than the arena), so a slot of this call is good until the next call.
     * `slots[p]` and `languages[p]` get the slot and the fallback language of each event of part p.
     */
    place(renderer, parts) {
        for (let attempt = 0;; attempt++) {
            if (this.tryPlace(renderer, parts))
                return;
            if (attempt > 0 || this.count === 0) {
                // the frame alone does not fit
                const bytes = this.bytes.length * 2;
                if (bytes > MAX_BYTES) {
                    throw new AkemiSubError('invalid-state', 'the events of a frame are over the shared limit');
                }
                this.buffers = SharedEventArena.allocate(this.capacity, bytes);
                ({
                    ints: this.ints,
                    times: this.times,
                    spans: this.spans,
                    bytes: this.bytes,
                } = this.views());
            }
            this.empty();
        }
    }
    empty() {
        this.slotOf.clear();
        this.used = 0;
        this.count = 0;
        this.generation++;
        this.resets++;
    }
    // False when an event did not fit
    tryPlace(renderer, parts) {
        const { slotOf } = this;
        for (const part of parts) {
            const slots = new Int32Array(part.count);
            const languages = new Uint8Array(part.count);
            for (let i = 0; i < part.count; i++) {
                const ev = part.events[i];
                let slot = slotOf.get(ev);
                if (slot === undefined) {
                    if (this.count === this.capacity)
                        return false;
                    slot = this.count;
                    if (!this.write(renderer.track, ev, slot))
                        return false;
                    slotOf.set(ev, slot);
                    this.count++;
                }
                slots[i] = slot;
                languages[i] = renderer.languageOf(ev);
            }
            part.slots = slots;
            part.languages = languages;
        }
        return true;
    }
    write(track, ev, slot) {
        const { events, strings } = track;
        const { ints, times, spans } = this;
        ints[slot * INTS] = events.readOrder[ev];
        ints[slot * INTS + 1] = events.layer[ev];
        ints[slot * INTS + 2] = events.style[ev];
        ints[slot * INTS + 3] = events.marginL[ev];
        ints[slot * INTS + 4] = events.marginR[ev];
        ints[slot * INTS + 5] = events.marginV[ev];
        times[slot * 2] = events.start[ev];
        times[slot * 2 + 1] = events.duration[ev];
        const text = this.append(strings.get(events.textId[ev]));
        if (text < 0)
            return false;
        spans[slot * SPANS] = text;
        spans[slot * SPANS + 1] = this.used - text;
        const effect = this.append(strings.get(events.effectId[ev]));
        if (effect < 0)
            return false;
        spans[slot * SPANS + 2] = effect;
        spans[slot * SPANS + 3] = this.used - effect;
        return true;
    }
    // The offset the text starts at, or -1 when it does not fit
    append(text) {
        const start = this.used;
        const { scratch, encoder, bytes } = this;
        for (let at = 0; at < text.length;) {
            let end = Math.min(text.length, at + CHUNK_CHARS);
            // a pair of surrogates is not cut
            if (end < text.length && (text.charCodeAt(end - 1) & 0xfc00) === 0xd800)
                end--;
            const { written } = encoder.encodeInto(at === 0 && end === text.length ? text : text.substring(at, end), scratch);
            if (this.used + written > bytes.length) {
                this.used = start;
                return -1;
            }
            bytes.set(scratch.subarray(0, written), this.used);
            this.used += written;
            at = end;
        }
        return start;
    }
}
/** What a party that draws has read of an arena. */
export class SharedEventReader {
    buffers;
    ints;
    times;
    spans;
    bytes;
    // by slot: the generation it was read in, 0 for none
    stamp;
    generation = 0;
    // the slots read by the last `read`
    fresh;
    scratch = new Uint8Array(1 << 12);
    decoder = new TextDecoder();
    constructor(buffers, capacity) {
        this.buffers = buffers;
        this.stamp = new Uint32Array(capacity);
        this.fresh = new Int32Array(capacity);
        ({ ints: this.ints, times: this.times, spans: this.spans, bytes: this.bytes } = this.view());
    }
    view() {
        const b = this.buffers;
        return {
            ints: new Int32Array(b.ints),
            times: new Float64Array(b.times),
            spans: new Int32Array(b.spans),
            bytes: new Uint8Array(b.bytes),
        };
    }
    /** The arena was made again. */
    attach(buffers) {
        if (buffers.id === this.buffers.id)
            return;
        this.buffers = buffers;
        ({ ints: this.ints, times: this.times, spans: this.spans, bytes: this.bytes } = this.view());
    }
    /** The slots `read` filled, in order, up to the count it returned. */
    get filled() {
        return this.fresh;
    }
    /**
     * Copies the events in `slots` that this reader has not read in `generation` into the slots of
     * `track`. Returns how many, listed in `filled`. A new generation forgets all it read before.
     */
    read(track, slots, generation) {
        if (generation !== this.generation) {
            this.generation = generation;
            this.stamp.fill(0);
        }
        const { events, strings } = track;
        const { ints, times, spans, stamp } = this;
        let n = 0;
        for (let i = 0; i < slots.length; i++) {
            const slot = slots[i];
            if (stamp[slot] === generation)
                continue;
            stamp[slot] = generation;
            this.fresh[n++] = slot;
            events.readOrder[slot] = ints[slot * INTS];
            events.layer[slot] = ints[slot * INTS + 1];
            events.style[slot] = ints[slot * INTS + 2];
            events.marginL[slot] = ints[slot * INTS + 3];
            events.marginR[slot] = ints[slot * INTS + 4];
            events.marginV[slot] = ints[slot * INTS + 5];
            const start = times[slot * 2];
            const duration = times[slot * 2 + 1];
            events.start[slot] = start;
            events.duration[slot] = duration;
            events.end[slot] = start + duration;
            strings.put(events.textId[slot], this.decode(spans[slot * SPANS], spans[slot * SPANS + 1]));
            strings.put(events.effectId[slot], this.decode(spans[slot * SPANS + 2], spans[slot * SPANS + 3]));
        }
        return n;
    }
    // A decoder may refuse a view of shared memory, so the bytes are copied to a scratch buffer of
    // this thread first. Long text, such as a drawing, is decoded in pieces.
    decode(offset, length) {
        if (length === 0)
            return '';
        const { bytes, decoder } = this;
        let scratch = this.scratch;
        if (scratch.length < length) {
            // frame-loop-ignore: grows to the longest event, then stays
            scratch = this.scratch = new Uint8Array(Math.min(Math.max(length, 2 * scratch.length), 1 << 22));
        }
        let text = '';
        for (let at = 0; at < length;) {
            const n = Math.min(scratch.length, length - at);
            scratch.set(bytes.subarray(offset + at, offset + at + n));
            // a character cut between two pieces is kept by the decoder for the next one
            // frame-loop-ignore: the string of an event that was not read before
            text += decoder.decode(scratch.subarray(0, n), { stream: at + n < length });
            at += n;
        }
        return text;
    }
}
