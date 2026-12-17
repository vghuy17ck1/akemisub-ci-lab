export declare class SetDigest {
    private a0;
    private a1;
    private b0;
    private b1;
    private c0;
    private c1;
    clear(): void;
    /** Makes the digest match every glyph. */
    setFull(): void;
    add(glyph: number): void;
    /** Adds the inclusive range [first, last]. */
    addRange(first: number, last: number): void;
    private isFull;
    private addRangeTo;
    mayHave(glyph: number): boolean;
    /** True when the two digests may share a glyph. */
    mayIntersect(o: SetDigest): boolean;
}
