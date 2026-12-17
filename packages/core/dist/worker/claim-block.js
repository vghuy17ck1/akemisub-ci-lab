// The work of one shared frame, as units that the parties of the pool claim from each other. Lives
// in shared memory, so the layout worker and the helpers read and claim from the same words.
// A unit is events drawn together: the events of one text, or a batch of tiny ones. Every party
// has a queue of units, claims from its front and, when that is empty, takes from the end of the
// queue with the most time left.
/** The most parties of a pool, the layout worker among them. */
export const MAX_CLAIM_PARTIES = 8;
const HEADER = 16;
const FRAME = 0;
const UNITS = 1;
const PARTIES = 2;
const QUEUES = HEADER;
// per queue: first unit, units, microseconds left, next unit a thief tries (counting down)
const QUEUE_WORDS = 4;
const Q_START = 0;
const Q_LEN = 1;
const Q_LEFT = 2;
const Q_TAIL = 3;
const FIRST_ARRAY = QUEUES + QUEUE_WORDS * MAX_CLAIM_PARTIES;
// arrays of one word for each event, per unit and per position of the frame's list
const ARRAYS = 7;
export class ClaimBlock {
    static nextId = 1;
    id;
    capacity;
    buffers;
    ints;
    // by unit: who has it (party + 1, 0 for nobody), its first position in `order`, its events, its
    // predicted microseconds
    claim;
    start;
    length;
    micros;
    // by place in the queues: the position in the frame's list
    order;
    // by position in the frame's list: the slot in the arena and the language of the event
    slot;
    language;
    units = 0;
    placed = 0;
    party = -1;
    constructor(buffers) {
        if (typeof buffers === 'number') {
            const bytes = 4 * (FIRST_ARRAY + ARRAYS * buffers);
            this.buffers = {
                id: ClaimBlock.nextId++,
                capacity: buffers,
                ints: new SharedArrayBuffer(bytes),
            };
        }
        else {
            this.buffers = buffers;
        }
        this.id = this.buffers.id;
        this.capacity = this.buffers.capacity;
        const n = this.capacity;
        const ints = new Int32Array(this.buffers.ints);
        this.ints = ints;
        const at = (k) => ints.subarray(FIRST_ARRAY + k * n, FIRST_ARRAY + (k + 1) * n);
        this.claim = at(0);
        this.start = at(1);
        this.length = at(2);
        this.micros = at(3);
        this.order = at(4);
        this.slot = at(5);
        this.language = at(6);
    }
    /** The id of the frame the block holds, which a helper checks before it claims. */
    get frame() {
        return Atomics.load(this.ints, FRAME);
    }
    get unitCount() {
        return this.ints[UNITS];
    }
    /** @frameLoop */
    unitMicros(unit) {
        return this.micros[unit];
    }
    /** Starts a frame of `parties` queues with no units. The helpers have not been asked yet. @frameLoop */
    begin(frame, parties) {
        // frame-loop-ignore: a failure
        if (parties > MAX_CLAIM_PARTIES)
            throw new RangeError('too many parties for a claim block');
        this.units = 0;
        this.placed = 0;
        this.party = -1;
        this.claim.fill(0);
        for (let p = 0; p < parties; p++) {
            const q = QUEUES + QUEUE_WORDS * p;
            this.ints[q + Q_START] = 0;
            this.ints[q + Q_LEN] = 0;
            this.ints[q + Q_LEFT] = 0;
            this.ints[q + Q_TAIL] = 0;
        }
        this.ints[PARTIES] = parties;
        this.ints[UNITS] = 0;
        Atomics.store(this.ints, FRAME, frame);
    }
    /** Gives the event at `position` of the frame's list its slot in the arena and its language. @frameLoop */
    setEvent(position, slot, language) {
        this.slot[position] = slot;
        this.language[position] = language;
    }
    /** Starts the queue of `party`, which takes the units added until the next queue. @frameLoop */
    beginQueue(party) {
        if (this.party >= 0)
            this.endQueue();
        this.party = party;
        const q = QUEUES + QUEUE_WORDS * party;
        this.ints[q + Q_START] = this.units;
    }
    /** Starts a unit of the queue, predicted to take `micros`. @frameLoop */
    beginUnit(micros) {
        const u = this.units++;
        this.start[u] = this.placed;
        this.length[u] = 0;
        this.micros[u] = Math.max(1, micros);
        const q = QUEUES + QUEUE_WORDS * this.party;
        this.ints[q + Q_LEFT] = this.ints[q + Q_LEFT] + Math.max(1, micros);
    }
    /** Adds `micros` to the time predicted for the last unit and its queue, for events batched into it. @frameLoop */
    growUnit(micros) {
        const add = Math.max(1, micros);
        this.micros[this.units - 1] = this.micros[this.units - 1] + add;
        const q = QUEUES + QUEUE_WORDS * this.party;
        this.ints[q + Q_LEFT] = this.ints[q + Q_LEFT] + add;
    }
    /** Adds the event at `position` of the frame's list to the last unit. @frameLoop */
    addEvent(position) {
        this.order[this.placed++] = position;
        this.length[this.units - 1] = this.length[this.units - 1] + 1;
    }
    /** Ends the frame's units. The helpers are asked after this. @frameLoop */
    seal() {
        if (this.party >= 0)
            this.endQueue();
        this.ints[UNITS] = this.units;
    }
    /** @frameLoop */
    endQueue() {
        const q = QUEUES + QUEUE_WORDS * this.party;
        const first = this.ints[q + Q_START];
        this.ints[q + Q_LEN] = this.units - first;
        this.ints[q + Q_TAIL] = this.units;
        this.party = -1;
    }
    /** The party that has unit `u`, or -1 for nobody. */
    claimedBy(u) {
        return Atomics.load(this.claim, u) - 1;
    }
    /** The position of event `k` of unit `u` in the frame's list. @frameLoop */
    positionOf(u, k) {
        return this.order[this.start[u] + k];
    }
    /** The events of unit `u`. @frameLoop */
    eventsOf(u) {
        return this.length[u];
    }
    /** @frameLoop */
    slotOf(position) {
        return this.slot[position];
    }
    /** @frameLoop */
    languageOf(position) {
        return this.language[position];
    }
}
/** One party's side of the claims: its place in its own queue. */
export class Claimer {
    block;
    ints;
    claim;
    micros;
    party = 0;
    cursor = 0;
    end = 0;
    frame = -1;
    /** Units this party took from the end of another queue in the frame. */
    steals = 0;
    // For tests: a party that steals first, so that the other queues are emptied from the end
    stealFirst = false;
    constructor(block) {
        this.block = block;
        // the block hides its words, so the claimer reads them through the same buffer
        this.ints = new Int32Array(block.buffers.ints);
        const n = block.capacity;
        this.claim = this.ints.subarray(FIRST_ARRAY, FIRST_ARRAY + n);
        this.micros = this.ints.subarray(FIRST_ARRAY + 3 * n, FIRST_ARRAY + 4 * n);
    }
    /** Starts claiming for `party` in the block's frame. False when the frame is not `frame`. @frameLoop */
    begin(party, frame) {
        if (this.block.frame !== frame)
            return false;
        this.party = party;
        this.frame = frame;
        const q = QUEUES + QUEUE_WORDS * party;
        this.cursor = this.ints[q + Q_START];
        this.end = this.cursor + this.ints[q + Q_LEN];
        this.steals = 0;
        return true;
    }
    /** The next unit this party has, or -1 when there is none left. @frameLoop */
    next() {
        if (this.block.frame !== this.frame)
            return -1;
        if (this.stealFirst) {
            const stolen = this.steal();
            if (stolen >= 0)
                return stolen;
        }
        while (this.cursor < this.end) {
            const u = this.cursor++;
            if (Atomics.compareExchange(this.claim, u, 0, this.party + 1) === 0) {
                const q = QUEUES + QUEUE_WORDS * this.party;
                Atomics.sub(this.ints, q + Q_LEFT, this.micros[u]);
                return u;
            }
        }
        return this.steal();
    }
    // The queue with the most time left gives its last unit that nobody has.
    /** @frameLoop */
    steal() {
        const parties = this.ints[PARTIES];
        let skip = 0;
        for (;;) {
            let best = -1;
            let most = 0;
            for (let p = 0; p < parties; p++) {
                if (p === this.party || (skip & (1 << p)) !== 0)
                    continue;
                const left = Atomics.load(this.ints, QUEUES + QUEUE_WORDS * p + Q_LEFT);
                if (left > most) {
                    most = left;
                    best = p;
                }
            }
            if (best < 0)
                return -1;
            const q = QUEUES + QUEUE_WORDS * best;
            const first = this.ints[q + Q_START];
            const u = Atomics.sub(this.ints, q + Q_TAIL, 1) - 1;
            if (u < first) {
                skip |= 1 << best;
                continue;
            }
            if (Atomics.compareExchange(this.claim, u, 0, this.party + 1) === 0) {
                Atomics.sub(this.ints, q + Q_LEFT, this.micros[u]);
                this.steals++;
                return u;
            }
        }
    }
}
