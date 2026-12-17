// A small typed event emitter. Listeners that throw do not stop the engine.
export class TypedEmitter {
    listeners = new Map();
    /** Called when the first listener of a type is added or the last one removed. */
    onListening = () => { };
    /** Adds a listener and returns a function that removes it. */
    on(type, listener) {
        let set = this.listeners.get(type);
        if (!set) {
            set = new Set();
            this.listeners.set(type, set);
        }
        const first = set.size === 0;
        set.add(listener);
        if (first)
            this.onListening(type, true);
        return () => this.off(type, listener);
    }
    off(type, listener) {
        const set = this.listeners.get(type);
        if (!set?.delete(listener))
            return;
        if (set.size === 0)
            this.onListening(type, false);
    }
    /** True while a listener of the type exists. Check before building an event that costs work. */
    has(type) {
        return (this.listeners.get(type)?.size ?? 0) > 0;
    }
    emit(type, event) {
        for (const listener of this.listeners.get(type) ?? []) {
            try {
                listener(event);
            }
            catch (error) {
                // report it without stopping the other listeners or the engine
                queueMicrotask(() => {
                    throw error;
                });
            }
        }
    }
    clear() {
        this.listeners.clear();
    }
}
