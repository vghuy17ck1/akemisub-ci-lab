// Track type from the option, the file extension, then the content (spec 06 section 3).
import { AkemiSubError } from '../errors/akemisub-error.js';
const TYPES = ['ass', 'ssa', 'srt', 'vtt'];
const SNIFF_BYTES = 4096;
export function detectTrackType(input) {
    if (input.type !== undefined) {
        if (!TYPES.includes(input.type)) {
            throw new AkemiSubError('invalid-argument', 'type must be ass, ssa, srt or vtt', {
                details: { type: input.type },
            });
        }
        return input.type;
    }
    const byExtension = input.url === undefined ? undefined : typeFromUrl(input.url);
    if (byExtension)
        return byExtension;
    const bySniffing = input.content === undefined ? undefined : sniff(input.content);
    if (bySniffing)
        return bySniffing;
    throw new AkemiSubError('unknown-track-type', 'cannot tell if the track is ASS, SSA, SRT or WebVTT, pass its type', { details: { url: input.url } });
}
function typeFromUrl(url) {
    const path = url.split(/[?#]/, 1)[0] ?? '';
    const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
    return TYPES.includes(extension) ? extension : undefined;
}
function sniff(content) {
    const head = typeof content === 'string' ? content.slice(0, SNIFF_BYTES) : decodeHead(content);
    const text = head.replace(/^﻿/, '').trimStart();
    if (text.startsWith('WEBVTT'))
        return 'vtt';
    if (/^\[Script Info\]/i.test(text) || /^\[V4\+? Styles\]/im.test(text)) {
        return /^\[V4 Styles\]/im.test(text) ? 'ssa' : 'ass';
    }
    if (/^\d+[ \t]*\r?\n[ \t]*\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}[ \t]*-->/.test(text))
        return 'srt';
    return undefined;
}
function decodeHead(bytes) {
    const head = bytes.subarray(0, SNIFF_BYTES);
    if (head[0] === 0xff && head[1] === 0xfe)
        return new TextDecoder('utf-16le').decode(head);
    if (head[0] === 0xfe && head[1] === 0xff)
        return new TextDecoder('utf-16be').decode(head);
    return new TextDecoder('utf-8').decode(head);
}
