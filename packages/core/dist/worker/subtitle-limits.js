// Size limits on a subtitle source, checked before it is parsed.
import { AkemiSubError } from '../errors/akemisub-error.js';
const DIALOGUE = 'Dialogue:';
/** Counts the `Dialogue:` lines of an ASS source without parsing it. */
export function countDialogueLines(data) {
    if (typeof data === 'string') {
        let n = 0;
        for (let i = data.indexOf(DIALOGUE); i >= 0; i = data.indexOf(DIALOGUE, i + 1)) {
            if (i === 0 || data.charCodeAt(i - 1) === 10)
                n++;
        }
        return n;
    }
    let n = 0;
    const last = data.length - DIALOGUE.length;
    for (let i = 0; i <= last; i++) {
        if (data[i] !== 0x44 || (i > 0 && data[i - 1] !== 10))
            continue;
        let k = 1;
        while (k < DIALOGUE.length && data[i + k] === DIALOGUE.charCodeAt(k))
            k++;
        if (k === DIALOGUE.length)
            n++;
    }
    return n;
}
/** Throws `too-large` when the source is over a limit. */
export function checkSubtitleSize(data, limits) {
    const { maxSubtitleBytes, maxEvents } = limits;
    if (maxSubtitleBytes !== undefined) {
        const bytes = sourceBytes(data, maxSubtitleBytes);
        if (bytes > maxSubtitleBytes) {
            throw new AkemiSubError('too-large', `subtitle source is ${bytes} bytes, over the limit of ${maxSubtitleBytes}`, {
                details: { bytes, maxSubtitleBytes },
            });
        }
    }
    if (maxEvents === undefined)
        return;
    const events = countDialogueLines(data);
    if (events > maxEvents) {
        throw new AkemiSubError('too-large', `subtitle source has ${events} events, over the limit of ${maxEvents}`, {
            details: { events, maxEvents },
        });
    }
}
/** Throws `too-large` when a parsed track has more events than allowed. */
export function checkEventCount(events, limits) {
    if (limits.maxEvents !== undefined && events > limits.maxEvents) {
        throw new AkemiSubError('too-large', `subtitle track has ${events} events, over the limit of ${limits.maxEvents}`, {
            details: { events, maxEvents: limits.maxEvents },
        });
    }
}
// The bytes of a source, or any number over `limit` or at most `limit` when the bounds decide
// whether it is over, so that a text under the limit is not counted. A string takes at least a byte
// for each UTF-16 unit, and at most three, or four for a lone high surrogate at its end.
function sourceBytes(data, limit) {
    if (typeof data !== 'string')
        return data.byteLength;
    if (data.length > limit)
        return utf8Length(data);
    if (3 * data.length + 1 <= limit)
        return 0;
    return utf8Length(data);
}
function utf8Length(text) {
    let n = 0;
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        if (c < 0x80)
            n += 1;
        else if (c < 0x800)
            n += 2;
        else if (c >= 0xd800 && c < 0xdc00) {
            n += 4;
            i++;
        }
        else
            n += 3;
    }
    return n;
}
