import { AkemiSubError } from '../errors/index.js';
export function createParseError(format, reason, line, message) {
    const details = { format, reason, line };
    return new AkemiSubError('parse-error', `${format} line ${line}: ${message}`, { details });
}
export function parseDetails(error) {
    return error.code === 'parse-error' ? error.details : undefined;
}
