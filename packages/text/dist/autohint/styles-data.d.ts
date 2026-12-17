export declare const GROUP_DEFAULT = 0;
export declare const GROUP_CJK = 1;
export declare const GROUP_INDIC = 2;
export declare const WS_LATIN = 0;
export declare const WS_CJK = 1;
export declare const WS_INDIC = 2;
export declare const WS_DUMMY = 3;
export declare const BLUE_TOP: number;
export declare const BLUE_SUB_TOP: number;
export declare const BLUE_NEUTRAL: number;
export declare const BLUE_ADJUSTMENT: number;
export declare const BLUE_X_HEIGHT: number;
export declare const BLUE_LONG: number;
export interface BlueSpec {
    readonly clusters: readonly (readonly number[])[];
    readonly flags: number;
}
export interface ScriptClass {
    readonly group: number;
    readonly hbTag: number;
    readonly hintTopToBottom: boolean;
    readonly stdChars: readonly (readonly number[])[];
    readonly blues: readonly BlueSpec[];
    readonly baseRanges: readonly number[];
    readonly nonBaseRanges: readonly number[];
}
export interface StyleClass {
    readonly writingSystem: number;
    readonly scriptIndex: number;
    readonly feature: number;
}
export declare const SCRIPTS: readonly ScriptClass[];
export declare const LATN_DFLT_STYLE = 57;
export declare const NONE_DFLT_STYLE = 66;
export declare const HANI_DFLT_STYLE = 86;
export declare const STYLES: readonly StyleClass[];
