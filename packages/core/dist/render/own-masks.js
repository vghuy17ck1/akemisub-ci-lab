// Byte buffers for the masks an event makes itself (vector clips, backgrounds) while it is kept,
// in power of two sizes so a freed buffer fits the next mask of its class. The bytes held, in use
// or free, stay under the budget.
const MIN_CLASS = 8;
export class OwnMaskStore {
    budget;
    total = 0;
    free = [];
    constructor(budget) {
        this.budget = budget;
    }
    /** A buffer of at least `size` bytes, or null when the budget has no room for it. @frameLoop */
    take(size) {
        const cls = Math.max(MIN_CLASS, 32 - Math.clz32(size - 1));
        const list = this.free[cls];
        const reused = list?.pop();
        if (reused)
            return reused;
        const bytes = 2 ** cls;
        if (this.total + bytes > this.budget) {
            // buffers waiting in the free lists give way to a size that is needed now
            this.drop();
            if (this.total + bytes > this.budget)
                return null;
        }
        this.total += bytes;
        // frame-loop-ignore: a new buffer when none of the class is free, within the budget
        return new Uint8Array(bytes);
    }
    /** Takes a buffer back for later masks. @frameLoop */
    give(buffer) {
        const cls = 31 - Math.clz32(buffer.length);
        const list = this.free[cls];
        if (list) {
            // frame-loop-ignore: bounded by the budget
            list.push(buffer);
        }
        else {
            // frame-loop-ignore: one list per size class in use
            this.free[cls] = [buffer];
        }
    }
    /** @frameLoop */
    drop() {
        for (const list of this.free) {
            if (!list)
                continue;
            for (const b of list)
                this.total -= b.length;
            list.length = 0;
        }
    }
}
