export declare class Reader {
    readonly data: Uint8Array;
    readonly table: string;
    pos: number;
    constructor(data: Uint8Array, table: string);
    private need;
    u8(): number;
    u16(): number;
    u32(): number;
    skip(n: number): void;
    bytes(n: number): Uint8Array;
    /** UIntBase128 (ReadBase128). */
    base128(): number;
    /** 255UInt16 (Read255UShort). */
    u255(): number;
}
