export declare const UNICODE_VERSION = "18.0.0";
/** ISO 15924 codes by script index, four letters each. */
export declare const SCRIPT_CODES: string;
/** u32: gc in bits 0-4, ccc in bits 5-12, script index in bits 13-20, joining type in bits 21-23. */
export declare const RECORDS: string;
/** u16 per 1024 code points: stage 2 block. */
export declare const STAGE1: string;
/** u16 blocks of 32: stage 3 block. */
export declare const STAGE2: string;
/** u16 blocks of 32: record index. */
export declare const STAGE3: string;
/** u32 pairs sorted by the first: code point, mirrored code point. */
export declare const MIRRORING: string;
/** u32 triples sorted by the first: code point, first part, second part (0 for a singleton; bit 31: never composed). */
export declare const DECOMPOSITION: string;
/** u32 pairs: inclusive ranges. */
export declare const EXTENDED_PICTOGRAPHIC: string;
