// A font worker that stays silent must not hold fonts up for good
const WAIT_MS = 10_000;
// Another font worker is asked for when this much waits for one: less decodes before it starts
const WORTH_A_WORKER_BYTES = 512 * 1024;
export class FontUnpacker {
    ask;
    lanes = [];
    waiting = new Map();
    queue = [];
    asking;
    full = false; // the page makes no more font workers
    dead = false;
    nextId = 0;
    /** `ask` has the page make a font worker, which answers through `connect`. */
    constructor(ask) {
        this.ask = ask;
    }
    /** A channel to a new font worker, or none when the page makes no more. */
    connect(port) {
        clearTimeout(this.asking);
        this.asking = undefined;
        if (this.dead)
            port?.close();
        else if (port)
            this.addLane(port);
        else if (this.lanes.length === 0)
            this.fail();
        else
            this.full = true;
        this.pump();
    }
    /**
     * Takes the font workers the page started with the files of `init`, and returns `fonts` with
     * those files unpacked.
     */
    initFonts(lanes, fonts) {
        this.nextId = fonts.length;
        const out = fonts.map((font) => Promise.resolve(font));
        for (const { port, ids } of lanes) {
            const lane = this.addLane(port);
            for (const id of ids) {
                const font = fonts[id];
                if (typeof font !== 'object')
                    continue;
                out[id] = this.expect(id, lane).then((data) => data ? { name: font.name, data: data.buffer } : font);
            }
        }
        return Promise.all(out);
    }
    /** Stops using font workers: callers unpack their files themselves. */
    fail() {
        this.dead = true;
        clearTimeout(this.asking);
        for (const lane of this.lanes.splice(0))
            lane.port.close();
        for (const id of [...this.waiting.keys()])
            this.settle(id, null);
        for (const { done } of this.queue.splice(0))
            done(null);
    }
    /** The unpacked file, or null when the caller has to unpack it. `data` is left as it is. */
    unpack(data) {
        if (this.dead)
            return Promise.resolve(null);
        return new Promise((done) => {
            this.queue.push({ data, done });
            this.pump();
        });
    }
    addLane(port) {
        const lane = { port, busy: 0 };
        port.onmessage = (event) => {
            const { id, data } = event.data;
            this.settle(id, data ? new Uint8Array(data) : null);
            this.pump();
        };
        this.lanes.push(lane);
        return lane;
    }
    // A font worker gets one file at a time, so a new one can take what still waits
    pump() {
        while (this.queue.length > 0) {
            const lane = this.lanes.find((l) => l.busy === 0);
            if (!lane)
                break;
            const { data, done } = this.queue.shift();
            const copy = data.slice().buffer;
            const id = this.nextId++;
            void this.expect(id, lane).then(done);
            lane.port.postMessage({ id, data: copy }, [copy]);
        }
        if (this.queue.length === 0 || this.asking !== undefined || this.full)
            return;
        const waitingBytes = this.queue.reduce((sum, q) => sum + q.data.length, 0);
        if (this.lanes.length > 0 && waitingBytes < WORTH_A_WORKER_BYTES)
            return;
        this.asking = setTimeout(() => this.fail(), WAIT_MS);
        this.ask();
    }
    expect(id, lane) {
        lane.busy++;
        return new Promise((done) => {
            this.waiting.set(id, { lane, done, timer: setTimeout(() => this.fail(), WAIT_MS) });
        });
    }
    settle(id, data) {
        const waiting = this.waiting.get(id);
        if (!waiting)
            return;
        this.waiting.delete(id);
        clearTimeout(waiting.timer);
        waiting.lane.busy--;
        waiting.done(data);
    }
}
