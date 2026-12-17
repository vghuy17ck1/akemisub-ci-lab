export interface ScriptInfo {
    readonly name: string;
    readonly ranges: readonly (readonly [number, number])[];
    readonly probes: readonly number[];
}
export declare const SCRIPT_NAMES: readonly string[];
/** The script of a code point, or undefined when it is in none of the listed scripts. */
export declare function scriptOf(codepoint: number): ScriptInfo | undefined;
