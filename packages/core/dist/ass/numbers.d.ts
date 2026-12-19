export declare function skipSpaces(str: string, pos?: number): number;
export declare function rskipSpaces(str: string, endPos: number, limit?: number): number;
export declare function assStrcasecmp(s1: string, s2: string): number;
export declare function assStrncasecmp(s1: string, s2: string, n: number, offset1?: number): number;
export interface IntParseResult {
    readonly ok: boolean;
    readonly value: number;
    readonly nextPos: number;
}
export declare function mystrtou32Modulo(str: string, startPos: number, base: number): IntParseResult;
export declare function mystrtoi32(str: string, startPos: number, baseArg: number): IntParseResult;
export declare function parseIntHeader(str: string, startPos?: number): number;
/** @frameLoop */
export declare function assBswap32(x: number): number;
export declare function parseColorHeader(str: string, startPos?: number): number;
export declare function parseBool(str: string, startPos?: number): number;
export interface TimecodeParseResult {
    readonly ok: boolean;
    readonly ms: number;
}
export declare function string2timecode(str: string, startPos?: number): TimecodeParseResult;
/** @frameLoop */
export declare function numpad2align(valArg: number): number;
