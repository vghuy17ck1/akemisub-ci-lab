export declare class TypedEmitter<M extends object> {
    private readonly listeners;
    /** Called when the first listener of a type is added or the last one removed. */
    onListening: (type: keyof M, listening: boolean) => void;
    /** Adds a listener and returns a function that removes it. */
    on<K extends keyof M>(type: K, listener: (event: M[K]) => void): () => void;
    off<K extends keyof M>(type: K, listener: (event: M[K]) => void): void;
    /** True while a listener of the type exists. Check before building an event that costs work. */
    has(type: keyof M): boolean;
    emit<K extends keyof M>(type: K, event: M[K]): void;
    clear(): void;
}
