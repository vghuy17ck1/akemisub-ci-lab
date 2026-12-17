import { base64Bytes } from '../base64.js';
import { BIDI_BRACKETS, BIDI_CLASS_BLOCKS, BIDI_CLASS_INDEX } from './data.js';
const BLOCK_SHIFT = 7;
const BLOCK_MASK = 127;
function u16(bytes) {
    const out = new Uint16Array(bytes.length >> 1);
    for (let i = 0; i < out.length; i++) {
        out[i] = bytes[i * 2] | (bytes[i * 2 + 1] << 8);
    }
    return out;
}
function u32(bytes) {
    const out = new Uint32Array(bytes.length >> 2);
    for (let i = 0; i < out.length; i++) {
        out[i] =
            (bytes[i * 4] |
                (bytes[i * 4 + 1] << 8) |
                (bytes[i * 4 + 2] << 16) |
                (bytes[i * 4 + 3] << 24)) >>>
                0;
    }
    return out;
}
const classIndex = u16(base64Bytes(BIDI_CLASS_INDEX));
const classBlocks = base64Bytes(BIDI_CLASS_BLOCKS);
const brackets = u32(base64Bytes(BIDI_BRACKETS));
const BRACKET_COUNT = brackets.length >> 1;
const OPENING_FLAG = 0x80000000;
/**
 * Bidi_Class of a code point, as a BC_* value.
 *
 * @frameLoop
 */
export function bidiClass(cp) {
    if (cp < 0 || cp > 0x10ffff)
        return 0;
    const block = classIndex[cp >> BLOCK_SHIFT];
    return classBlocks[(block << BLOCK_SHIFT) | (cp & BLOCK_MASK)];
}
/**
 * Bracket identity of a code point: the canonical opening bracket of its pair, positive for an
 * opening bracket and negative for a closing one. 0 when the code point is not a paired bracket.
 *
 * @frameLoop
 */
export function bidiBracket(cp) {
    let lo = 0;
    let hi = BRACKET_COUNT - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const key = brackets[mid * 2];
        if (key === cp) {
            const value = brackets[mid * 2 + 1];
            const opening = value & ~OPENING_FLAG;
            return value >= OPENING_FLAG ? opening : -opening;
        }
        if (key < cp)
            lo = mid + 1;
        else
            hi = mid - 1;
    }
    return 0;
}
