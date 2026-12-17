import { MAX_INTERNED_LENGTH } from '../model.js';
import { mystrtoi32 } from '../numbers.js';
import { assStrtodValue } from '../strtod.js';
import { assEventHasHardOverrides, cAtoi, dtoi32, lookupStyleStrict, parseAlphaTag, parseColorTag, } from './math.js';
import { packStyles } from './pack-styles.js';
import { SCROLL_BT, SCROLL_LR, SCROLL_RL, SCROLL_TB } from './state.js';
import { ASS_OVERRIDE_BIT_SELECTIVE_FONT_SCALE } from './style-override.js';
import { matchAssTag, OP_DRAWING, OP_GLYPH, OP_RESET_PWR, TAG_1A, TAG_2A, TAG_2C, TAG_3A, TAG_3C, TAG_4A, TAG_4C, TAG_A, TAG_ALPHA, TAG_AN, TAG_B, TAG_BE, TAG_BLUR, TAG_BORD, TAG_C, TAG_CLIP, TAG_FADE, TAG_FAX, TAG_FAY, TAG_FE, TAG_FN, TAG_FRX, TAG_FRY, TAG_FRZ, TAG_FS, TAG_FSC, TAG_FSCX, TAG_FSCY, TAG_FSP, TAG_I, TAG_ICLIP, TAG_K, TAG_KF, TAG_KO, TAG_KT, TAG_MOVE, TAG_ORG, TAG_P, TAG_PBO, TAG_POS, TAG_Q, TAG_R, TAG_S, TAG_SHAD, TAG_T, TAG_U, TAG_XBORD, TAG_XSHAD, TAG_YBORD, TAG_YSHAD, } from './tag-table.js';
export const EFF_NONE = 0;
export const EFF_BANNER = 1;
export const EFF_SCROLL = 2;
const MAX_VALID_NARGS = 7;
function skipSpaces(str, pos, end) {
    let p = pos;
    while (p < end) {
        const c = str.charCodeAt(p);
        if (c !== 0x20 /* ' ' */ && c !== 0x09 /* '\t' */)
            break;
        p++;
    }
    return p;
}
function rskipSpaces(str, pos, limit) {
    let p = pos;
    while (p > limit) {
        const c = str.charCodeAt(p - 1);
        if (c !== 0x20 /* ' ' */ && c !== 0x09 /* '\t' */)
            break;
        p--;
    }
    return p;
}
function pushArg(starts, ends, nargs, str, start, end) {
    if (nargs <= MAX_VALID_NARGS) {
        const trimmedEnd = rskipSpaces(str, end, start);
        if (trimmedEnd > start) {
            starts[nargs] = start;
            ends[nargs] = trimmedEnd;
            return nargs + 1;
        }
    }
    return nargs;
}
// Ported from libass/ass_parse.c:ass_apply_transition_effects (lines 923-1012).
export function parseTransitionEffect(effect) {
    const nulIdx = effect.indexOf('\0');
    const end = nulIdx >= 0 ? nulIdx : effect.length;
    if (end === 0) {
        return { kind: EFF_NONE, scrollDir: 0, delay: 0, y0: 0, y1: 0 };
    }
    const v = [0, 0, 0, 0];
    let cnt = 0;
    let p = 0;
    while (cnt < 4) {
        const semi = effect.indexOf(';', p);
        if (semi < 0 || semi >= end)
            break;
        p = semi + 1;
        v[cnt++] = cAtoi(effect, p, end);
    }
    if (effect.startsWith('Banner;')) {
        if (cnt < 1) {
            return { kind: EFF_NONE, scrollDir: 0, delay: 0, y0: 0, y1: 0 };
        }
        const scrollDir = cnt >= 2 && v[1] !== 0 ? SCROLL_LR : SCROLL_RL;
        return {
            kind: EFF_BANNER,
            scrollDir,
            delay: v[0],
            y0: 0,
            y1: 0,
        };
    }
    let scrollDir = 0;
    if (effect.startsWith('Scroll up;')) {
        scrollDir = SCROLL_BT;
    }
    else if (effect.startsWith('Scroll down;')) {
        scrollDir = SCROLL_TB;
    }
    else {
        return { kind: EFF_NONE, scrollDir: 0, delay: 0, y0: 0, y1: 0 };
    }
    if (cnt < 3) {
        return { kind: EFF_NONE, scrollDir: 0, delay: 0, y0: 0, y1: 0 };
    }
    const v0 = v[0];
    const v1 = v[1];
    return {
        kind: EFF_SCROLL,
        scrollDir,
        delay: v[2],
        y0: Math.min(v0, v1),
        y1: Math.max(v0, v1),
    };
}
/** The ops of whole events: the ops of one event are not split over two chunks. */
export class AssOpChunk {
    count = 0;
    capacity;
    opCode;
    opNargs;
    opFlags;
    opI0;
    opI1;
    opI2;
    opI3;
    opF0;
    opF1;
    opF2;
    opF3;
    constructor(capacity) {
        this.capacity = capacity;
        this.opCode = new Uint8Array(capacity);
        this.opNargs = new Uint8Array(capacity);
        this.opFlags = new Uint8Array(capacity);
        this.opI0 = new Int32Array(capacity);
        this.opI1 = new Int32Array(capacity);
        this.opI2 = new Int32Array(capacity);
        this.opI3 = new Int32Array(capacity);
        this.opF0 = new Float64Array(capacity);
        this.opF1 = new Float64Array(capacity);
        this.opF2 = new Float64Array(capacity);
        this.opF3 = new Float64Array(capacity);
    }
    /** Replaces the ops with `from`'s in `[start, from.count)`. */
    take(from, start) {
        const end = from.count;
        this.opCode.set(from.opCode.subarray(start, end));
        this.opNargs.set(from.opNargs.subarray(start, end));
        this.opFlags.set(from.opFlags.subarray(start, end));
        this.opI0.set(from.opI0.subarray(start, end));
        this.opI1.set(from.opI1.subarray(start, end));
        this.opI2.set(from.opI2.subarray(start, end));
        this.opI3.set(from.opI3.subarray(start, end));
        this.opF0.set(from.opF0.subarray(start, end));
        this.opF1.set(from.opF1.subarray(start, end));
        this.opF2.set(from.opF2.subarray(start, end));
        this.opF3.set(from.opF3.subarray(start, end));
        this.count = end - start;
    }
}
class OpWriter {
    // 3.2 MB a chunk
    static CHUNK = 65_536;
    chunks;
    /** Ops in all chunks. */
    count = 0;
    /** The chunk being written, and where its current event starts. */
    index = 0;
    start = 0;
    chunk;
    constructor(firstCapacity) {
        this.chunk = new AssOpChunk(Math.min(Math.max(firstCapacity, 64), OpWriter.CHUNK));
        this.chunks = [this.chunk];
    }
    beginEvent() {
        this.start = this.chunk.count;
    }
    /** Empties the chunks, which are written again from the first. */
    clear() {
        this.count = 0;
        this.index = 0;
        this.start = 0;
        this.chunk = this.chunks[0];
        this.chunk.count = 0;
    }
    // Takes the event written so far to a chunk with room for more of it. An event with a chunk to
    // itself gets a larger one in its place.
    move() {
        const from = this.chunk;
        const length = from.count - this.start;
        if (this.start > 0)
            this.index++;
        let to = this.chunks[this.index];
        if (!to || to === from || to.capacity <= length) {
            to = new AssOpChunk(Math.max(OpWriter.CHUNK, 2 * length));
            this.chunks[this.index] = to;
        }
        to.take(from, this.start);
        from.count = this.start;
        this.chunk = to;
        this.start = 0;
    }
    emit(code, nargs, flags, i0, i1, i2, i3, f0, f1, f2, f3) {
        if (this.chunk.count === this.chunk.capacity)
            this.move();
        const chunk = this.chunk;
        const idx = chunk.count++;
        this.count++;
        chunk.opCode[idx] = code;
        chunk.opNargs[idx] = nargs;
        chunk.opFlags[idx] = flags;
        chunk.opI0[idx] = i0;
        chunk.opI1[idx] = i1;
        chunk.opI2[idx] = i2;
        chunk.opI3[idx] = i3;
        chunk.opF0[idx] = f0;
        chunk.opF1[idx] = f1;
        chunk.opF2[idx] = f2;
        chunk.opF3[idx] = f3;
    }
}
export function tokenizeAssTrack(track, options) {
    const strings = [];
    const stringMap = new Map();
    const internString = (str) => {
        const short = str.length <= MAX_INTERNED_LENGTH;
        const existing = short ? stringMap.get(str) : undefined;
        if (existing !== undefined)
            return existing;
        const id = strings.length;
        strings.push(str);
        if (short)
            stringMap.set(str, id);
        return id;
    };
    const packedStyles = packStyles(track.styles.toArray(), internString);
    const styleStrings = strings.length;
    const eventCount = track.events.count;
    const eventOpChunk = new Int32Array(eventCount);
    const eventOpStart = new Int32Array(eventCount);
    const eventOpEnd = new Int32Array(eventCount);
    const eventStartMs = new Float64Array(eventCount);
    const eventDurationMs = new Int32Array(eventCount);
    const eventStyleIndex = new Int32Array(eventCount);
    const eventHasHardOverrides = new Uint8Array(eventCount);
    const eventEffectKind = new Uint8Array(eventCount);
    const eventEffectScrollDir = new Uint8Array(eventCount);
    const eventEffectDelay = new Int32Array(eventCount);
    const eventEffectY0 = new Int32Array(eventCount);
    const eventEffectY1 = new Int32Array(eventCount);
    const argStarts = new Int32Array(MAX_VALID_NARGS + 1);
    const argEnds = new Int32Array(MAX_VALID_NARGS + 1);
    let maxEventGlyphs = 1;
    let totalTextLength = 0;
    const trackWrapStyle = track.info.wrapStyle;
    // what every event needs before its tags are read
    const readEvent = (evIdx) => {
        const eff = parseTransitionEffect(track.strings.get(track.events.effectId[evIdx]));
        eventEffectKind[evIdx] = eff.kind;
        eventEffectScrollDir[evIdx] = eff.scrollDir;
        eventEffectDelay[evIdx] = eff.delay;
        eventEffectY0[evIdx] = eff.y0;
        eventEffectY1[evIdx] = eff.y1;
        eventStartMs[evIdx] = track.events.start[evIdx];
        eventDurationMs[evIdx] = track.events.duration[evIdx] | 0;
        eventStyleIndex[evIdx] = track.events.style[evIdx];
        eventOpStart[evIdx] = -1;
        eventOpEnd[evIdx] = -1;
    };
    for (let evIdx = 0; evIdx < eventCount; evIdx++) {
        const text = track.strings.get(track.events.textId[evIdx]);
        const nulIdx = text.indexOf('\0');
        const textEnd = nulIdx >= 0 ? nulIdx : text.length;
        totalTextLength += textEnd;
        if (textEnd > maxEventGlyphs) {
            maxEventGlyphs = textEnd;
        }
        readEvent(evIdx);
    }
    // the first chunk is smaller for a script that cannot fill one
    const reserved = options?.lazy ? totalTextLength >> 3 : eventCount * 8;
    const ops = new OpWriter(options?.sparse ? Math.min(reserved, 16_384) : reserved);
    const tokenizeEvent = (evIdx) => {
        const text = track.strings.get(track.events.textId[evIdx]);
        const nulIdx = text.indexOf('\0');
        const textEnd = nulIdx >= 0 ? nulIdx : text.length;
        const eventKind = eventEffectKind[evIdx];
        const eventDuration = eventDurationMs[evIdx];
        const evStyle = eventStyleIndex[evIdx];
        eventHasHardOverrides[evIdx] = assEventHasHardOverrides(text, textEnd);
        ops.beginEvent();
        let tokWrapStyle = eventKind === EFF_BANNER ? 2 : trackWrapStyle;
        let tokDrawingScale = 0;
        let blockDirtyPwr = false;
        const tokenizeTags = (startPos, endPos, nestedMode) => {
            let p = startPos;
            let q = p;
            let nested = nestedMode;
            for (; p < endPos; p = q) {
                while (p < endPos && text.charCodeAt(p) !== 0x5c /* '\\' */) {
                    p++;
                }
                if (p >= endPos || text.charCodeAt(p) !== 0x5c /* '\\' */) {
                    break;
                }
                p++;
                if (p !== endPos) {
                    p = skipSpaces(text, p, endPos);
                }
                q = p;
                while (q !== endPos &&
                    text.charCodeAt(q) !== 0x28 /* '(' */ &&
                    text.charCodeAt(q) !== 0x5c /* '\\' */) {
                    q++;
                }
                if (q === p) {
                    continue;
                }
                const nameEnd = q;
                let nargs = 0;
                let hasBackslashArg = false;
                if (q !== endPos && text.charCodeAt(q) === 0x28 /* '(' */) {
                    q++;
                    while (true) {
                        if (q !== endPos) {
                            q = skipSpaces(text, q, endPos);
                        }
                        let r = q;
                        while (r !== endPos &&
                            text.charCodeAt(r) !== 0x2c /* ',' */ &&
                            text.charCodeAt(r) !== 0x5c /* '\\' */ &&
                            text.charCodeAt(r) !== 0x29 /* ')' */) {
                            r++;
                        }
                        if (r !== endPos && text.charCodeAt(r) === 0x2c /* ',' */) {
                            nargs = pushArg(argStarts, argEnds, nargs, text, q, r);
                            q = r + 1;
                        }
                        else {
                            if (r !== endPos && text.charCodeAt(r) === 0x5c /* '\\' */) {
                                hasBackslashArg = true;
                                let paren = -1;
                                for (let k = r; k < endPos; k++) {
                                    if (text.charCodeAt(k) === 0x29 /* ')' */) {
                                        paren = k;
                                        break;
                                    }
                                }
                                r = paren >= 0 ? paren : endPos;
                            }
                            nargs = pushArg(argStarts, argEnds, nargs, text, q, r);
                            q = r;
                            if (q !== endPos) {
                                q++;
                            }
                            break;
                        }
                    }
                }
                const matched = matchAssTag(text, p, nameEnd);
                if (!matched) {
                    continue;
                }
                const entry = matched.entry;
                if (!entry.complex) {
                    nargs = pushArg(argStarts, argEnds, nargs, text, matched.afterName, nameEnd);
                }
                const a0Start = argStarts[0];
                const a0End = argEnds[0];
                switch (entry.id) {
                    case TAG_XBORD:
                    case TAG_YBORD:
                    case TAG_XSHAD:
                    case TAG_YSHAD:
                    case TAG_FAX:
                    case TAG_FAY:
                    case TAG_BLUR:
                    case TAG_FSCX:
                    case TAG_FSCY:
                    case TAG_FSP:
                    case TAG_BORD:
                    case TAG_FRX:
                    case TAG_FRY:
                    case TAG_FRZ:
                    case TAG_BE:
                    case TAG_KT:
                    case TAG_KF:
                    case TAG_KO:
                    case TAG_K:
                    case TAG_SHAD:
                    case TAG_PBO: {
                        const dval = nargs > 0 ? assStrtodValue(text, a0Start) : 0;
                        ops.emit(entry.id, nargs, 0, 0, 0, 0, 0, dval, 0, 0, 0);
                        break;
                    }
                    case TAG_FSC: {
                        ops.emit(TAG_FSC, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
                        break;
                    }
                    case TAG_FS: {
                        let dval = 0;
                        let isRelative = 0;
                        if (nargs > 0) {
                            dval = assStrtodValue(text, a0Start);
                            const firstCh = text.charCodeAt(a0Start);
                            if (firstCh === 0x2b /* '+' */ || firstCh === 0x2d /* '-' */) {
                                isRelative = 1;
                            }
                        }
                        ops.emit(TAG_FS, nargs, isRelative, 0, 0, 0, 0, dval, 0, 0, 0);
                        break;
                    }
                    case TAG_ICLIP:
                    case TAG_CLIP: {
                        const mode = entry.id === TAG_ICLIP ? 1 : 0;
                        if (nargs === 4) {
                            const x0 = mystrtoi32(text, a0Start, 10).value;
                            const y0 = mystrtoi32(text, argStarts[1], 10).value;
                            const x1 = mystrtoi32(text, argStarts[2], 10).value;
                            const y1 = mystrtoi32(text, argStarts[3], 10).value;
                            ops.emit(entry.id, 4, mode, x0, y0, x1, y1, 0, 0, 0, 0);
                        }
                        else if (nargs === 1 || nargs === 2) {
                            const scale = nargs === 2 ? Math.max(mystrtoi32(text, a0Start, 10).value, 1) : 1;
                            const textIdx = nargs - 1;
                            const clipText = text.slice(argStarts[textIdx], argEnds[textIdx]);
                            const clipId = internString(clipText);
                            ops.emit(entry.id, nargs, mode, scale, clipId, 0, 0, 0, 0, 0, 0);
                        }
                        break;
                    }
                    case TAG_MOVE: {
                        if (nargs !== 4 && nargs !== 6)
                            break;
                        const x1 = assStrtodValue(text, a0Start);
                        const y1 = assStrtodValue(text, argStarts[1]);
                        const x2 = assStrtodValue(text, argStarts[2]);
                        const y2 = assStrtodValue(text, argStarts[3]);
                        let t1 = 0;
                        let t2 = 0;
                        if (nargs === 6) {
                            t1 = mystrtoi32(text, argStarts[4], 10).value;
                            t2 = mystrtoi32(text, argStarts[5], 10).value;
                            if (t1 > t2) {
                                const tmp = t2;
                                t2 = t1;
                                t1 = tmp;
                            }
                        }
                        if (t1 <= 0 && t2 <= 0) {
                            t1 = 0;
                            t2 = eventDuration;
                        }
                        ops.emit(TAG_MOVE, nargs, 0, t1, t2, 0, 0, x1, y1, x2, y2);
                        break;
                    }
                    case TAG_POS:
                    case TAG_ORG: {
                        if (nargs !== 2)
                            break;
                        const v1 = assStrtodValue(text, a0Start);
                        const v2 = assStrtodValue(text, argStarts[1]);
                        ops.emit(entry.id, 2, 0, 0, 0, 0, 0, v1, v2, 0, 0);
                        break;
                    }
                    case TAG_FADE: {
                        if (nargs !== 2 && nargs !== 7)
                            break;
                        let a1;
                        let a2;
                        let a3;
                        let t1;
                        let t2;
                        let t3;
                        let t4;
                        if (nargs === 2) {
                            a1 = 0xff;
                            a2 = 0;
                            a3 = 0xff;
                            t1 = -1;
                            t2 = mystrtoi32(text, a0Start, 10).value;
                            t3 = mystrtoi32(text, argStarts[1], 10).value;
                            t4 = -1;
                        }
                        else {
                            a1 = mystrtoi32(text, a0Start, 10).value;
                            a2 = mystrtoi32(text, argStarts[1], 10).value;
                            a3 = mystrtoi32(text, argStarts[2], 10).value;
                            t1 = mystrtoi32(text, argStarts[3], 10).value;
                            t2 = mystrtoi32(text, argStarts[4], 10).value;
                            t3 = mystrtoi32(text, argStarts[5], 10).value;
                            t4 = mystrtoi32(text, argStarts[6], 10).value;
                        }
                        if (t1 === -1 && t4 === -1) {
                            t1 = 0;
                            t4 = eventDuration;
                            t3 = (t4 - t3) | 0;
                        }
                        ops.emit(TAG_FADE, nargs, 0, t1, t2, t3, t4, a1, a2, a3, 0);
                        break;
                    }
                    case TAG_T: {
                        const cnt = nargs - 1;
                        let t1 = 0;
                        let t2 = 0;
                        let accel = 1.0;
                        if (cnt === 3) {
                            t1 = mystrtoi32(text, a0Start, 10).value;
                            t2 = mystrtoi32(text, argStarts[1], 10).value;
                            accel = assStrtodValue(text, argStarts[2]);
                        }
                        else if (cnt === 2) {
                            t1 = dtoi32(assStrtodValue(text, a0Start));
                            t2 = dtoi32(assStrtodValue(text, argStarts[1]));
                            accel = 1.0;
                        }
                        else if (cnt === 1) {
                            t1 = 0;
                            t2 = 0;
                            accel = assStrtodValue(text, a0Start);
                        }
                        if (t2 === 0) {
                            t2 = eventDuration;
                        }
                        const validSubtags = cnt >= 0 && cnt <= 3 && hasBackslashArg;
                        const setsPwr = nested || validSubtags ? 1 : 0;
                        if (setsPwr) {
                            blockDirtyPwr = true;
                        }
                        ops.emit(TAG_T, nargs, setsPwr, t1, t2, 0, 0, accel, 0, 0, 0);
                        if (!validSubtags) {
                            break;
                        }
                        const subStart = argStarts[cnt];
                        const subEnd = argEnds[cnt];
                        if (subEnd < endPos) {
                            tokenizeTags(subStart, subEnd, true);
                            ops.emit(OP_RESET_PWR, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
                            blockDirtyPwr = false;
                        }
                        else {
                            nested = true;
                            q = subStart;
                        }
                        break;
                    }
                    case TAG_FN: {
                        let hasCustom = false;
                        let familyId = -1;
                        let vertical = 0;
                        if (nargs > 0) {
                            const rawSlice = text.slice(a0Start, a0End);
                            if (rawSlice !== '0') {
                                hasCustom = true;
                                const trimmedStart = skipSpaces(text, a0Start, a0End);
                                const familyRaw = text.slice(trimmedStart, a0End);
                                if (familyRaw.length > 0 && familyRaw.charCodeAt(0) === 0x40 /* '@' */) {
                                    vertical = 1;
                                    familyId = internString(familyRaw.slice(1));
                                }
                                else {
                                    vertical = 0;
                                    familyId = internString(familyRaw);
                                }
                            }
                        }
                        const flags = (hasCustom ? 1 : 0) | (vertical << 1);
                        ops.emit(TAG_FN, nargs, flags, familyId, 0, 0, 0, 0, 0, 0, 0);
                        break;
                    }
                    case TAG_C:
                    case TAG_2C:
                    case TAG_3C:
                    case TAG_4C: {
                        const color = nargs > 0 ? parseColorTag(text, a0Start) : 0;
                        ops.emit(entry.id, nargs, 0, color | 0, 0, 0, 0, 0, 0, 0, 0);
                        break;
                    }
                    case TAG_ALPHA:
                    case TAG_1A:
                    case TAG_2A:
                    case TAG_3A:
                    case TAG_4A: {
                        const alpha = nargs > 0 ? parseAlphaTag(text, a0Start) : 0;
                        ops.emit(entry.id, nargs, 0, alpha | 0, 0, 0, 0, 0, 0, 0, 0);
                        break;
                    }
                    case TAG_R: {
                        let targetStyle = evStyle;
                        if (nargs > 0) {
                            const styleName = text.slice(a0Start, a0End);
                            const found = lookupStyleStrict(track.styles, styleName, track.strings);
                            if (found >= 0) {
                                targetStyle = found;
                            }
                            else {
                                options?.onWarning?.({
                                    type: 'parse-warning',
                                    code: 'ass-unknown-style',
                                    message: `Warning: no style named '${styleName}' found`,
                                    line: 0,
                                });
                            }
                        }
                        ops.emit(TAG_R, nargs, 0, targetStyle, 0, 0, 0, 0, 0, 0, 0);
                        break;
                    }
                    case TAG_AN:
                    case TAG_A:
                    case TAG_B:
                    case TAG_I:
                    case TAG_S:
                    case TAG_U:
                    case TAG_P:
                    case TAG_Q:
                    case TAG_FE: {
                        const ival = nargs > 0 ? mystrtoi32(text, a0Start, 10).value : 0;
                        if (entry.id === TAG_P) {
                            tokDrawingScale = Math.max(ival, 0);
                        }
                        else if (entry.id === TAG_Q) {
                            tokWrapStyle = nargs > 0 && ival >= 0 && ival <= 3 ? ival : trackWrapStyle;
                        }
                        ops.emit(entry.id, nargs, 0, ival, 0, 0, 0, 0, 0, 0, 0);
                        break;
                    }
                }
            }
        };
        let p = 0;
        while (p < textEnd) {
            let emittedChar = false;
            while (p < textEnd) {
                if (text.charCodeAt(p) === 0x7b /* '{' */) {
                    const closeBrace = text.indexOf('}', p);
                    if (closeBrace >= 0 && closeBrace < textEnd) {
                        tokenizeTags(p, closeBrace, false);
                        if (blockDirtyPwr) {
                            ops.emit(OP_RESET_PWR, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
                            blockDirtyPwr = false;
                        }
                        p = closeBrace + 1;
                        continue;
                    }
                }
                if (tokDrawingScale !== 0) {
                    let q = p;
                    if (text.charCodeAt(p) === 0x7b /* '{' */) {
                        q++;
                    }
                    q = text.indexOf('{', q);
                    if (q < 0 || q > textEnd)
                        q = textEnd;
                    const drawId = internString(text.slice(p, q));
                    ops.emit(OP_DRAWING, 0, 0, drawId, 0, 0, 0, 0, 0, 0, 0);
                    p = q;
                    emittedChar = true;
                    break;
                }
                else {
                    const ch = text.charCodeAt(p);
                    let code = 0;
                    if (ch === 0x09 /* '\t' */) {
                        p++;
                        code = 0x20;
                    }
                    else if (ch === 0x5c /* '\\' */ && p + 1 < textEnd) {
                        const next = text.charCodeAt(p + 1);
                        if (next === 0x4e /* 'N' */ || (next === 0x6e /* 'n' */ && tokWrapStyle === 2)) {
                            p += 2;
                            code = 0x0a;
                        }
                        else if (next === 0x6e /* 'n' */) {
                            p += 2;
                            code = 0x20;
                        }
                        else if (next === 0x68 /* 'h' */) {
                            p += 2;
                            code = 0xa0;
                        }
                        else if (next === 0x7b /* '{' */) {
                            p += 2;
                            code = 0x7b;
                        }
                        else if (next === 0x7d /* '}' */) {
                            p += 2;
                            code = 0x7d;
                        }
                        else {
                            p++;
                            code = 0x5c;
                        }
                    }
                    else {
                        code = text.codePointAt(p);
                        p += code > 0xffff ? 2 : 1;
                    }
                    ops.emit(OP_GLYPH, 0, 0, code, 0, 0, 0, 0, 0, 0, 0);
                    emittedChar = true;
                    break;
                }
            }
            if (!emittedChar)
                break;
        }
        eventOpChunk[evIdx] = ops.index;
        eventOpStart[evIdx] = ops.start;
        eventOpEnd[evIdx] = ops.chunk.count;
    };
    if (!options?.lazy) {
        for (let evIdx = 0; evIdx < eventCount; evIdx++)
            tokenizeEvent(evIdx);
    }
    const program = {
        playResX: track.info.resolvedPlayResX,
        playResY: track.info.resolvedPlayResY,
        wrapStyle: trackWrapStyle,
        styles: packedStyles,
        overrideStyles: null,
        selectiveOverrides: ASS_OVERRIDE_BIT_SELECTIVE_FONT_SCALE,
        strings,
        maxEventGlyphs,
        eventCount,
        eventOpChunk,
        eventOpStart,
        eventOpEnd,
        eventStartMs,
        eventDurationMs,
        eventStyleIndex,
        eventHasHardOverrides,
        eventEffectKind,
        eventEffectScrollDir,
        eventEffectDelay,
        eventEffectY0,
        eventEffectY1,
        get opCount() {
            return ops.count;
        },
        opChunks: ops.chunks,
        ensureEvent(eventIndex) {
            if (eventOpStart[eventIndex] < 0) {
                tokenizeEvent(eventIndex);
            }
        },
        readEvent,
        dropEvents() {
            for (let id = styleStrings; id < strings.length; id++) {
                const str = strings[id];
                if (stringMap.get(str) === id)
                    stringMap.delete(str);
            }
            strings.length = styleStrings;
            ops.clear();
            eventOpStart.fill(-1);
        },
        getString(id) {
            return strings[id] ?? '';
        },
        internString,
    };
    return program;
}
