export declare class OwnMaskStore {
    private readonly budget;
    private total;
    private readonly free;
    constructor(budget: number);
    /** A buffer of at least `size` bytes, or null when the budget has no room for it. @frameLoop */
    take(size: number): Uint8Array | null;
    /** Takes a buffer back for later masks. @frameLoop */
    give(buffer: Uint8Array): void;
    /** @frameLoop */
    private drop;
}
