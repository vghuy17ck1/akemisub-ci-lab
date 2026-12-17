/** All error codes. Each module adds its own codes here as a group. */
export type AkemiSubErrorCode = 'invalid-argument' | 'invalid-state' | 'not-supported' | 'aborted' | 'internal' | 'parse-error' | 'ass-invalid-script' | 'ass-outline-failed' | 'ass-raster-failed' | 'font-load-failed' | 'font-index-invalid' | 'too-large' | 'track-load-failed' | 'unknown-track-type' | 'worker-failed';
export interface AkemiSubErrorOptions extends ErrorOptions {
    /** Machine-readable details, safe to log. */
    readonly details?: Readonly<Record<string, unknown>>;
}
/** Every akemisub throw and rejection. Match on `code`, never on `message`. */
export declare class AkemiSubError extends Error {
    readonly name = "AkemiSubError";
    readonly code: AkemiSubErrorCode;
    readonly details: Readonly<Record<string, unknown>> | undefined;
    constructor(code: AkemiSubErrorCode, message: string, options?: AkemiSubErrorOptions);
}
export declare function isAkemiSubError(value: unknown, code?: AkemiSubErrorCode): value is AkemiSubError;
