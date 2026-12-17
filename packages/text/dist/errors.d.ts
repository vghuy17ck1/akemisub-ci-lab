export type FontErrorCode = 'font-malformed' | 'font-unsupported';
/** A font that cannot be read. `table` names the sfnt table or container part at fault. */
export declare class FontError extends Error {
    readonly name = "FontError";
    readonly code: FontErrorCode;
    readonly table: string;
    constructor(code: FontErrorCode, table: string, message: string, options?: ErrorOptions);
}
export declare function malformed(table: string, message: string): FontError;
/** Shaping code that was not loaded yet; `loadShaper`, `loadAat` or `prepareShaping` loads it. */
export declare class ShaperNotLoadedError extends Error {
    readonly name = "ShaperNotLoadedError";
    /** The shaper kind, or 'aat'. */
    readonly kind: string;
    constructor(kind: string);
}
/** Outline code that was not loaded yet; `loadOutlineModule` or `openFace` loads it. */
export declare class OutlineModuleNotLoadedError extends Error {
    readonly name = "OutlineModuleNotLoadedError";
    readonly kind: 'cff' | 'autohint';
    constructor(kind: 'cff' | 'autohint');
}
