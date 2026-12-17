import { EventCost } from './event-cost.js';
export class EventShares {
    // how far over its share a party may be before it gives groups away, wide so that few move
    static SLACK = 1.6;
    // a heavy event this many times the rest of its frame leaves nothing worth sharing
    static OUTWEIGHS = 4;
    // what sending an event to a helper and back costs, however small the event is
    static EVENT_MS = 0.002;
    // a unit that claims are made on: events under this predicted time are batched, up to a count
    static TINY_MS = 0.05;
    static BATCH_EVENTS = 16;
    // the range of a unit's cost in microseconds, and of its number, in the keys that sort units
    static KEY_RANGE = 1 << 21;
    /** A text over this predicted time is split into units of one event, when claims share it. */
    static UNIT_SPLIT_MS = 3;
    // the characters of a text that its group is made from
    static KEY_CHARS = 512;
    maxGroups = 16_384;
    /**
     * Costs an event at least its guess in `predict` and `assign`, for the first frame after a seek:
     * the group of an event was last drawn from caches that are cold now. Learned costs stay as they are.
     */
    atLeastGuess = false;
    /** The party of each event of the last `assign`, by position: 0 is the layout worker. */
    party = new Uint8Array(0);
    cost = new Float32Array(0);
    // 1 while `cost` is only a guess
    guessed = new Uint8Array(0);
    // group + 1 of each event, 0 until it is seen
    group = new Int32Array(0);
    groups = new Map();
    // by position in the list of `assign`, the group the event went with. A group is a text, or one
    // event of a split text, numbered after the texts.
    assigned = new Int32Array(0);
    // by group: the last time measured for one of its events, 0 for none
    lastMs = new Float32Array(0);
    // by group: party + 1 of the last frame that drew it, 0 for none
    owner = new Uint8Array(0);
    // by group: its cost in the frame being assigned, below 0 when the frame has none of it
    groupMs = new Float32Array(0);
    present = new Int32Array(0);
    // by text: its cost in the frame being gathered
    textMs = new Float32Array(0);
    // the split groups of a frame, heaviest first
    order = new Int32Array(0);
    load = new Float64Array(0);
    // by party: the cost it was given, and how its times compare with such costs
    given = new Float64Array(0);
    speed = new Float64Array(0);
    // by event: its guess, 0 until it is needed
    guesses = new Float32Array(0);
    track;
    guess;
    /** By position in the list of the last `buildUnits`: 1 for an event that is in a unit. */
    unitEvents = new Uint8Array(0);
    // by group: its unit in the frame being built, -1 for none
    unitOf = new Int32Array(0);
    // by unit: its party, its cost, its first and last position and how many events it has
    unitParty = new Uint8Array(0);
    unitMs = new Float32Array(0);
    unitFirst = new Int32Array(0);
    unitLast = new Int32Array(0);
    unitSize = new Int32Array(0);
    // by position: the next position of the same unit
    nextOf = new Int32Array(0);
    unitKeys = new Float64Array(0);
    constructor(track, height) {
        this.track = track;
        this.guess = new EventCost(track, height);
    }
    /** @frameLoop */
    record(ev, ms) {
        const last = this.cost[ev];
        const first = last === 0 || this.guessed[ev] === 1;
        this.guessed[ev] = 0;
        // not 0, which means never seen
        this.cost[ev] = Math.max(0.001, first ? ms : (last + ms) / 2);
        this.lastMs[this.group[ev] - 1] = ms;
    }
    /** The predicted time of drawing `list[0, count)`. */
    predict(list, count) {
        this.grow(this.load.length);
        let total = 0;
        for (let i = 0; i < count; i++)
            total += this.costOf(list[i]);
        return total;
    }
    /** True when no cost of `list[0, count)` is a guess, after `predict`. */
    measuredOnly(list, count) {
        for (let i = 0; i < count; i++)
            if (this.guessed[list[i]] === 1)
                return false;
        return true;
    }
    /** The most characters of text in one event of `list[0, count)` that was not seen before. */
    longestUnseen(list, count) {
        this.grow(this.load.length);
        let longest = 0;
        for (let i = 0; i < count; i++) {
            const ev = list[i];
            // frame-loop-ignore: a record for each event, once
            if (this.group[ev] === 0)
                longest = Math.max(longest, this.track.events.getRecord(ev).Text.length);
        }
        return longest;
    }
    /** Takes the time of a frame that drew `list[0, count)` as a whole, after `predict`. */
    spread(list, count, ms) {
        const total = this.predict(list, count);
        for (let i = 0; i < count; i++) {
            const ev = list[i];
            this.record(ev, (this.cost[ev] * ms) / total);
        }
    }
    /** Takes what a party needed for the events of the last `assign`. @frameLoop */
    measured(party, ms) {
        const given = this.given[party];
        // too little work says nothing about the party
        if (!(given > 1))
            return;
        const speed = 0.75 * this.speed[party] + (0.25 * ms) / given;
        this.speed[party] = Math.min(2, Math.max(0.5, speed));
    }
    // An event not drawn yet is taken to cost what the last of its group did, as in typesetting that
    // has an event for each video frame.
    costOf(ev) {
        if (this.group[ev] === 0) {
            const g = this.groupOf(ev);
            this.group[ev] = g + 1;
            if (this.cost[ev] === 0) {
                this.cost[ev] = this.lastMs[g] || this.guess.estimate(ev);
                this.guessed[ev] = 1;
            }
        }
        const learned = this.cost[ev];
        return this.atLeastGuess ? Math.max(learned, this.guessOf(ev)) : learned;
    }
    guessOf(ev) {
        let ms = this.guesses[ev];
        if (ms === 0) {
            ms = this.guess.estimate(ev);
            this.guesses[ev] = ms;
        }
        return ms;
    }
    /**
     * Fills `party` for `list[0, count)`, spread over all `maxParties`. `layoutMs` is work the
     * layout worker has besides its events. False when there is little to share or one heavy event
     * outweighs the rest: the frame's renderer then draws all of it, with the raster pool.
     */
    assign(list, count, maxParties, layoutMs, budgetMs, splitMs = budgetMs) {
        this.grow(maxParties);
        const { assigned, group, groupMs, present, owner, load, given, speed, party } = this;
        const texts = this.track.events.count;
        let events = 0;
        let heaviest = 0;
        for (let i = 0; i < count; i++) {
            const ev = list[i];
            const ms = this.costOf(ev);
            events += ms;
            heaviest = Math.max(heaviest, ms);
        }
        const rest = events - heaviest;
        // a budget of 0 shares whatever it can
        const heavyOne = heaviest > budgetMs && heaviest > EventShares.OUTWEIGHS * rest;
        const gain = rest - count * EventShares.EVENT_MS;
        if (budgetMs > 0 && (gain < budgetMs / 2 || heavyOne))
            return false;
        const groups = this.gather(list, count, splitMs);
        const parties = maxParties;
        load.fill(0);
        load[0] = layoutMs;
        // groups stay where they were
        for (let j = 0; j < groups; j++) {
            const g = present[j];
            const p = owner[g] - 1;
            if (p >= 0 && p < parties) {
                load[p] = load[p] + groupMs[g] * speed[p];
            }
            else
                owner[g] = 0;
        }
        // the others go where there is least to do, an event of a split text where its text is
        for (let j = 0; j < groups; j++) {
            const g = present[j];
            if (owner[g] !== 0)
                continue;
            const text = g < texts ? g : group[g - texts] - 1;
            let q = owner[text] - 1;
            if (q < 0 || q >= parties) {
                q = this.least(parties);
                owner[text] = q + 1;
            }
            owner[g] = q + 1;
            load[q] = load[q] + groupMs[g] * speed[q];
        }
        this.spreadSplit(groups, parties);
        // and a party over its share gives groups away, when that leaves both under what it had
        let sum = 0;
        for (let p = 0; p < parties; p++)
            sum += load[p];
        const limit = (sum / parties) * EventShares.SLACK;
        given.fill(0);
        for (let j = 0; j < groups; j++) {
            const g = present[j];
            let p = owner[g] - 1;
            const q = this.least(parties);
            const ms = groupMs[g];
            const there = load[q] + ms * speed[q];
            if (load[p] > limit && there < load[p]) {
                load[p] = load[p] - ms * speed[p];
                load[q] = there;
                owner[g] = q + 1;
                p = q;
            }
            given[p] = given[p] + ms;
            groupMs[g] = -1;
        }
        for (let i = 0; i < count; i++)
            party[i] = owner[assigned[i]] - 1;
        return true;
    }
    /**
     * Puts the events of the last `assign` in `block`, a queue of units for each party: the events
     * of a group are a unit, the dearest first in each queue, and tiny units are batched. Events
     * that are not in a unit stay with the layout worker. @frameLoop
     */
    buildUnits(list, count, block) {
        const { assigned, party, unitOf, unitParty, unitMs, unitFirst, unitLast, unitSize, nextOf } = this;
        let units = 0;
        for (let i = 0; i < count; i++) {
            const g = assigned[i];
            let u = unitOf[g];
            if (u < 0) {
                u = units++;
                unitOf[g] = u;
                unitParty[u] = party[i];
                unitMs[u] = 0;
                unitFirst[u] = i;
                unitSize[u] = 0;
            }
            else {
                nextOf[unitLast[u]] = i;
            }
            nextOf[i] = -1;
            unitLast[u] = i;
            unitSize[u] = unitSize[u] + 1;
            unitMs[u] = unitMs[u] + this.cost[list[i]];
        }
        for (let i = 0; i < count; i++)
            unitOf[assigned[i]] = -1;
        // by party, then the dearest first
        const keys = this.unitKeys;
        for (let u = 0; u < units; u++) {
            const micros = Math.min(EventShares.KEY_RANGE - 1, Math.round(unitMs[u] * 1000));
            keys[u] =
                (unitParty[u] * EventShares.KEY_RANGE + (EventShares.KEY_RANGE - 1 - micros)) *
                    EventShares.KEY_RANGE +
                    u;
        }
        // frame-loop-ignore: a view and a numeric sort of the units of one frame
        const sorted = keys.subarray(0, units);
        // frame-loop-ignore: see above
        sorted.sort();
        this.unitEvents.fill(0, 0, count);
        let queue = -1;
        let batch = 0;
        for (let k = 0; k < units; k++) {
            const key = sorted[k];
            const u = key % EventShares.KEY_RANGE;
            const p = unitParty[u];
            if (p !== queue) {
                block.beginQueue(p);
                queue = p;
                batch = 0;
            }
            const ms = unitMs[u];
            const size = unitSize[u];
            if (ms < EventShares.TINY_MS && batch > 0 && batch + size <= EventShares.BATCH_EVENTS) {
                block.growUnit(Math.round(ms * 1000));
                batch += size;
            }
            else {
                block.beginUnit(Math.round(ms * 1000));
                batch = ms < EventShares.TINY_MS ? size : 0;
            }
            for (let i = unitFirst[u]; i >= 0; i = nextOf[i]) {
                block.addEvent(i);
                this.unitEvents[i] = 1;
            }
        }
        block.seal();
    }
    /** True when `list[0, count)` has enough work outside its largest group for a second party. */
    splittable(list, count, budgetMs) {
        this.grow(this.load.length);
        const { groupMs, present } = this;
        const groups = this.gather(list, count, budgetMs);
        let total = 0;
        let largest = 0;
        for (let j = 0; j < groups; j++) {
            const g = present[j];
            const ms = groupMs[g];
            total += ms;
            largest = Math.max(largest, ms);
            groupMs[g] = -1;
        }
        const rest = total - largest;
        const outweighed = largest > budgetMs && largest > EventShares.OUTWEIGHS * rest;
        const gain = budgetMs > 0 ? rest - count * EventShares.EVENT_MS : rest;
        return groups > 1 && gain >= budgetMs / 2 && !outweighed;
    }
    // Fills `assigned`, `present` and `groupMs` with what a frame keeps together: the events of a
    // text, or each of them alone when the text is over the budget. Returns the number of groups.
    gather(list, count, budgetMs) {
        const { assigned, group, groupMs, present, textMs } = this;
        const texts = this.track.events.count;
        for (let i = 0; i < count; i++) {
            const ev = list[i];
            const ms = this.costOf(ev);
            const text = group[ev] - 1;
            textMs[text] = textMs[text] + ms;
        }
        let groups = 0;
        for (let i = 0; i < count; i++) {
            const ev = list[i];
            const text = group[ev] - 1;
            const g = textMs[text] > budgetMs ? texts + ev : text;
            assigned[i] = g;
            if (groupMs[g] < 0) {
                groupMs[g] = 0;
                present[groups++] = g;
            }
            groupMs[g] = groupMs[g] + this.costOf(ev);
        }
        for (let i = 0; i < count; i++)
            textMs[group[list[i]] - 1] = 0;
        return groups;
    }
    // The heaviest events of split texts leave the parties over their share, the rest stay for the
    // warm caches.
    spreadSplit(groups, parties) {
        const { groupMs, present, order, owner, load, speed } = this;
        const texts = this.track.events.count;
        let split = 0;
        for (let j = 0; j < groups; j++) {
            const g = present[j];
            if (g < texts)
                continue;
            const ms = groupMs[g];
            let k = split++;
            for (; k > 0 && groupMs[order[k - 1]] < ms; k--) {
                order[k] = order[k - 1];
            }
            order[k] = g;
        }
        let sum = 0;
        for (let p = 0; p < parties; p++)
            sum += load[p];
        const share = sum / parties;
        for (let k = 0; k < split; k++) {
            const g = order[k];
            const p = owner[g] - 1;
            if (load[p] <= share)
                continue;
            const q = this.least(parties);
            const ms = groupMs[g];
            const there = load[q] + ms * speed[q];
            if (there >= load[p])
                continue;
            load[p] = load[p] - ms * speed[p];
            load[q] = there;
            owner[g] = q + 1;
        }
    }
    // The party with least to do. A tie goes to the lower one, so to the layout worker first.
    /** @frameLoop */
    least(parties) {
        const load = this.load;
        let least = 0;
        for (let p = 1; p < parties; p++)
            if (load[p] < load[least])
                least = p;
        return least;
    }
    groupOf(ev) {
        const key = this.key(ev);
        let g = this.groups.get(key);
        if (g === undefined) {
            g = this.groups.size;
            this.groups.set(key, g);
        }
        return g;
    }
    // A hash of the first characters of the text without its override blocks, and of how many such
    // characters there are. Two texts with one hash share a group, which only moves a cost guess from
    // one to the other. The blocks are jumped over, so a long drawing costs little.
    key(ev) {
        const text = this.track.events.getRecord(ev).Text;
        let hash = 0x811c9dc5;
        let hashed = 0;
        let outside = 0;
        let at = 0;
        while (at < text.length) {
            const open = text.indexOf('{', at);
            // an unclosed "{" is text
            const end = open >= 0 && text.indexOf('}', open + 1) >= 0 ? open : text.length;
            outside += end - at;
            for (; at < end && hashed < EventShares.KEY_CHARS; at++, hashed++) {
                hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193);
            }
            if (end === text.length)
                break;
            at = text.indexOf('}', end + 1) + 1;
        }
        return Math.imul(hash ^ outside, 0x01000193) >>> 0;
    }
    // Starts the groups and what was learned over. Only before the events of a frame are looked up.
    forget() {
        this.groups.clear();
        this.cost.fill(0);
        this.guessed.fill(0);
        this.group.fill(0);
        this.lastMs.fill(0);
        this.owner.fill(0);
    }
    // there are at most as many text groups as events, and then one for each event of a split text
    grow(parties) {
        const count = this.track.events.count;
        if (this.groups.size >= this.maxGroups)
            this.forget();
        if (this.cost.length < count) {
            const cost = new Float32Array(count);
            const group = new Int32Array(count);
            const owner = new Uint8Array(2 * count);
            const guessed = new Uint8Array(count);
            cost.set(this.cost);
            const guesses = new Float32Array(count);
            guesses.set(this.guesses);
            this.guesses = guesses;
            guessed.set(this.guessed);
            this.guessed = guessed;
            group.set(this.group);
            const lastMs = new Float32Array(count);
            lastMs.set(this.lastMs);
            this.lastMs = lastMs;
            owner.set(this.owner);
            this.cost = cost;
            this.group = group;
            this.owner = owner;
            this.groupMs = new Float32Array(2 * count).fill(-1);
            this.present = new Int32Array(count);
            this.textMs = new Float32Array(count);
            this.order = new Int32Array(count);
            this.assigned = new Int32Array(count);
            this.party = new Uint8Array(count);
            this.unitEvents = new Uint8Array(count);
            this.unitOf = new Int32Array(2 * count).fill(-1);
            this.unitParty = new Uint8Array(count);
            this.unitMs = new Float32Array(count);
            this.unitFirst = new Int32Array(count);
            this.unitLast = new Int32Array(count);
            this.unitSize = new Int32Array(count);
            this.nextOf = new Int32Array(count);
            this.unitKeys = new Float64Array(count);
        }
        if (this.load.length !== parties) {
            this.load = new Float64Array(parties);
            this.given = new Float64Array(parties);
            this.speed = new Float64Array(parties).fill(1);
        }
    }
}
