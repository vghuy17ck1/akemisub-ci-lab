/** Every akemisub throw and rejection. Match on `code`, never on `message`. */
export class AkemiSubError extends Error {
    name = 'AkemiSubError';
    code;
    details;
    constructor(code, message, options) {
        super(message, options);
        this.code = code;
        this.details = options?.details;
    }
}
export function isAkemiSubError(value, code) {
    return value instanceof AkemiSubError && (code === undefined || value.code === code);
}
