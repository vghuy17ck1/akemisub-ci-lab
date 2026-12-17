export declare function isAssSpace(code: number): boolean;
export declare function isAssDigit(code: number): boolean;
export interface AssStrtodResult {
    readonly value: number;
    readonly nextPos: number;
}
export declare function assStrtod(str: string, startPos?: number): AssStrtodResult;
export declare const EXACT_POWERS_OF_10: number[];
/**
 * The value of `assStrtod(str, startPos).value`, without the result object. A number of up to 15
 * digits with no exponent is an exact integer divided by an exact power of ten, which is what
 * assStrtod computes for it, so that case is done here and the rest goes to assStrtod.
 */
export declare function assStrtodValue(str: string, startPos?: number): number;
export declare function assAtof(str: string, startPos?: number): number;
