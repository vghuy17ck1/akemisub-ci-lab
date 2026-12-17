export interface NameRecord {
    readonly platformId: number;
    readonly encodingId: number;
    readonly languageId: number;
    readonly nameId: number;
    /** Decoded for Unicode (0), Microsoft (3) and Mac Roman (1, 0) records, else undefined. */
    readonly value: string | undefined;
    /** The raw string bytes. */
    readonly bytes: Uint8Array;
}
export declare function readNames(view: DataView, offset: number, length: number): NameRecord[];
