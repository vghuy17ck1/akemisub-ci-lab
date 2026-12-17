import { lrint } from '@akemisub/text';
import { assStrtod, EXACT_POWERS_OF_10, isAssDigit, isAssSpace } from '../ass/strtod.js';
import { OUTLINE_CONTOUR_END, OUTLINE_CUBIC_SPLINE, OUTLINE_LINE_SEGMENT, OUTLINE_MAX, resetRect, zeroRect, } from './outline.js';
const TOKEN_MOVE = 0;
const TOKEN_MOVE_NC = 1;
const TOKEN_LINE = 2;
const TOKEN_CUBIC_BEZIER = 3;
const TOKEN_B_SPLINE = 4;
const TOKEN_EXTEND_SPLINE = 5;
class DrawingTokenBuffer {
    types = new Uint8Array(64);
    px = new Int32Array(64);
    py = new Int32Array(64);
    count = 0;
    clear() {
        this.count = 0;
    }
    push(type, x, y) {
        if (this.count >= this.types.length) {
            const cap = this.types.length << 1;
            const nt = new Uint8Array(cap);
            const nx = new Int32Array(cap);
            const ny = new Int32Array(cap);
            nt.set(this.types);
            nx.set(this.px);
            ny.set(this.py);
            this.types = nt;
            this.px = nx;
            this.py = ny;
        }
        const idx = this.count++;
        this.types[idx] = type;
        this.px[idx] = x;
        this.py[idx] = y;
    }
}
const SCRATCH_TOKENS = new DrawingTokenBuffer();
const ENCODER = new TextEncoder();
// the drawing as bytes, one per character, which read faster than characters of a string
let chars = new Uint8Array(4096);
let charCount = 0;
// the number and the point read last, and where they ended
let numberEnd = 0;
let pointX = 0;
let pointY = 0;
let pointEnd = 0;
// A 0 after the text ends every number, so the loops that read one need no bounds check.
function loadChars(text) {
    charCount = text.length;
    if (chars.length <= charCount)
        chars = new Uint8Array(2 * charCount + 1);
    const done = ENCODER.encodeInto(text, chars);
    if (done.read !== charCount || done.written !== charCount) {
        for (let i = 0; i < charCount; i++)
            chars[i] = Math.min(text.charCodeAt(i), 0xff);
    }
    chars[charCount] = 0;
}
// assStrtod on the loaded text. A number of up to 15 digits with no exponent is an exact integer
// divided by an exact power of ten, and the rest goes to assStrtod.
function readNumber(text, start) {
    let p = start;
    let c = chars[p];
    while (isAssSpace(c))
        c = chars[++p];
    const negative = c === 0x2d;
    if (negative || c === 0x2b)
        c = chars[++p];
    const first = p;
    let mantissa = 0;
    while (isAssDigit(c)) {
        mantissa = mantissa * 10 + (c - 0x30);
        c = chars[++p];
    }
    let digits = p - first;
    let fraction = 0;
    if (c === 0x2e) {
        const point = p;
        c = chars[++p];
        while (isAssDigit(c)) {
            mantissa = mantissa * 10 + (c - 0x30);
            c = chars[++p];
        }
        fraction = p - point - 1;
        digits += fraction;
    }
    // no digits: assStrtod reads nothing, which ends each run of points before a command
    if (digits === 0) {
        numberEnd = start;
        return negative ? -0 : 0;
    }
    if (digits > 15 || c === 0x45 || c === 0x65) {
        const general = assStrtod(text, start);
        numberEnd = general.nextPos;
        return general.value;
    }
    numberEnd = p;
    if (fraction > 0)
        mantissa /= EXACT_POWERS_OF_10[fraction];
    return negative ? -mantissa : mantissa;
}
// Reads two numbers into pointX and pointY.
function readPoint(text, pos) {
    const x = readNumber(text, pos);
    const middle = numberEnd;
    if (middle === pos || !Number.isFinite(x)) {
        pointEnd = pos;
        return false;
    }
    const y = readNumber(text, middle);
    pointEnd = numberEnd;
    if (numberEnd === middle || !Number.isFinite(y)) {
        pointEnd = middle;
        return false;
    }
    pointX = lrint(x * 64);
    pointY = lrint(y * 64);
    return true;
}
// Reads points in groups and keeps the whole groups. Returns the place after the last number read.
function addManyPoints(text, pos, tokens, type, groupSize) {
    let next = pos;
    let whole = tokens.count;
    while (next < text.length || (tokens.count - whole) % groupSize !== 0) {
        const ok = readPoint(text, next);
        next = pointEnd;
        if (!ok)
            break;
        tokens.push(type, pointX, pointY);
        if (tokens.count - whole === groupSize)
            whole = tokens.count;
    }
    tokens.count = whole;
    return next;
}
function updateCbox(cbox, x, y) {
    if (x < cbox.xMin)
        cbox.xMin = x;
    if (x > cbox.xMax)
        cbox.xMax = x;
    if (y < cbox.yMin)
        cbox.yMin = y;
    if (y > cbox.yMax)
        cbox.yMax = y;
}
// drawing_add_curve in libass/ass_drawing.c
function drawingAddCurve(outline, cbox, tokens, idx0, spline, started) {
    let x0 = tokens.px[idx0];
    let y0 = tokens.py[idx0];
    let x1 = tokens.px[idx0 + 1];
    let y1 = tokens.py[idx0 + 1];
    let x2 = tokens.px[idx0 + 2];
    let y2 = tokens.py[idx0 + 2];
    let x3 = tokens.px[idx0 + 3];
    let y3 = tokens.py[idx0 + 3];
    updateCbox(cbox, x0, y0);
    updateCbox(cbox, x1, y1);
    updateCbox(cbox, x2, y2);
    updateCbox(cbox, x3, y3);
    if (spline) {
        const x01 = Math.trunc((x1 - x0) / 3);
        const y01 = Math.trunc((y1 - y0) / 3);
        const x12 = Math.trunc((x2 - x1) / 3);
        const y12 = Math.trunc((y2 - y1) / 3);
        const x23 = Math.trunc((x3 - x2) / 3);
        const y23 = Math.trunc((y3 - y2) / 3);
        x0 = x1 + ((x12 - x01) >> 1);
        y0 = y1 + ((y12 - y01) >> 1);
        x3 = x2 + ((x23 - x12) >> 1);
        y3 = y2 + ((y23 - y12) >> 1);
        x1 += x12;
        y1 += y12;
        x2 -= x12;
        y2 -= y12;
    }
    if (Math.abs(x0) > OUTLINE_MAX ||
        Math.abs(y0) > OUTLINE_MAX ||
        Math.abs(x1) > OUTLINE_MAX ||
        Math.abs(y1) > OUTLINE_MAX ||
        Math.abs(x2) > OUTLINE_MAX ||
        Math.abs(y2) > OUTLINE_MAX ||
        Math.abs(x3) > OUTLINE_MAX ||
        Math.abs(y3) > OUTLINE_MAX) {
        return false;
    }
    outline.ensure(outline.nPoints + 4, outline.nSegments + 1);
    if (!started && !outline.pushPoint(x0, y0))
        return false;
    return (outline.pushPoint(x1, y1) &&
        outline.pushPoint(x2, y2) &&
        outline.pushPoint(x3, y3) &&
        outline.pushSegment(OUTLINE_CUBIC_SPLINE));
}
// ass_drawing_parse in libass/ass_drawing.c
export function parseAssDrawing(text, outline, cbox, tokens = SCRATCH_TOKENS) {
    outline.clear();
    resetRect(cbox);
    tokens.clear();
    loadChars(text);
    let pos = 0;
    let mSeen = false;
    let splineStart = -1;
    const len = text.length;
    while (pos < len) {
        const cmd = chars[pos++];
        if (cmd === 0x6d) {
            // m
            mSeen = true;
            if (tokens.count === 0) {
                const ok = readPoint(text, pos);
                pos = pointEnd;
                if (!ok)
                    continue;
                tokens.push(TOKEN_MOVE, pointX, pointY);
            }
            pos = addManyPoints(text, pos, tokens, TOKEN_MOVE, 1);
        }
        else if (cmd === 0x6e) {
            // n
            if (tokens.count === 0) {
                const ok = readPoint(text, pos);
                pos = pointEnd;
                if (!ok)
                    continue;
                if (!mSeen) {
                    zeroRect(cbox);
                    return true;
                }
                tokens.push(TOKEN_MOVE_NC, pointX, pointY);
            }
            pos = addManyPoints(text, pos, tokens, TOKEN_MOVE_NC, 1);
        }
        else if (cmd === 0x6c) {
            // l
            if (tokens.count === 0)
                continue;
            pos = addManyPoints(text, pos, tokens, TOKEN_LINE, 1);
        }
        else if (cmd === 0x62) {
            // b
            if (tokens.count === 0)
                continue;
            pos = addManyPoints(text, pos, tokens, TOKEN_CUBIC_BEZIER, 3);
        }
        else if (cmd === 0x73) {
            // s
            if (tokens.count === 0)
                continue;
            splineStart = tokens.count - 1;
            const before = tokens.count;
            for (let k = 0; k < 3; k++) {
                const ok = readPoint(text, pos);
                pos = pointEnd;
                if (!ok)
                    break;
                tokens.push(TOKEN_B_SPLINE, pointX, pointY);
            }
            if (tokens.count - before < 3) {
                tokens.count = before;
                splineStart = -1;
                continue;
            }
            if (tokens.count >= 3) {
                pos = addManyPoints(text, pos, tokens, TOKEN_EXTEND_SPLINE, 1);
            }
        }
        else if (cmd === 0x70) {
            // p
            if (tokens.count < 3)
                continue;
            pos = addManyPoints(text, pos, tokens, TOKEN_EXTEND_SPLINE, 1);
        }
        else if (cmd === 0x63) {
            // c
            if (splineStart < 0)
                continue;
            for (let k = 0; k < 3; k++) {
                const src = splineStart + k;
                tokens.push(TOKEN_EXTEND_SPLINE, tokens.px[src], tokens.py[src]);
            }
            splineStart = -1;
        }
    }
    let started = false;
    let penX = 0;
    let penY = 0;
    const total = tokens.count;
    let t = 0;
    while (t < total) {
        const ty = tokens.types[t];
        if (ty === TOKEN_MOVE_NC) {
            penX = tokens.px[t];
            penY = tokens.py[t];
            updateCbox(cbox, penX, penY);
            t++;
        }
        else if (ty === TOKEN_MOVE) {
            penX = tokens.px[t];
            penY = tokens.py[t];
            updateCbox(cbox, penX, penY);
            if (started) {
                outline.ensure(outline.nPoints, outline.nSegments + 1);
                if (!outline.pushSegment(OUTLINE_LINE_SEGMENT | OUTLINE_CONTOUR_END)) {
                    outline.clear();
                    return false;
                }
                started = false;
            }
            t++;
        }
        else if (ty === TOKEN_LINE) {
            const tox = tokens.px[t];
            const toy = tokens.py[t];
            updateCbox(cbox, tox, toy);
            if (Math.abs(penX) > OUTLINE_MAX ||
                Math.abs(penY) > OUTLINE_MAX ||
                Math.abs(tox) > OUTLINE_MAX ||
                Math.abs(toy) > OUTLINE_MAX) {
                outline.clear();
                return false;
            }
            outline.ensure(outline.nPoints + 2, outline.nSegments + 1);
            if (!started && !outline.pushPoint(penX, penY)) {
                outline.clear();
                return false;
            }
            if (!outline.pushPoint(tox, toy) || !outline.pushSegment(OUTLINE_LINE_SEGMENT)) {
                outline.clear();
                return false;
            }
            started = true;
            t++;
        }
        else if (ty === TOKEN_CUBIC_BEZIER || ty === TOKEN_B_SPLINE) {
            if (t < 1 || t + 2 >= total)
                break;
            if (!drawingAddCurve(outline, cbox, tokens, t - 1, ty === TOKEN_B_SPLINE, started)) {
                outline.clear();
                return false;
            }
            started = true;
            t += 3;
        }
        else if (ty === TOKEN_EXTEND_SPLINE) {
            if (t < 3)
                break;
            if (!drawingAddCurve(outline, cbox, tokens, t - 3, true, started)) {
                outline.clear();
                return false;
            }
            started = true;
            t++;
        }
        else {
            t++;
        }
    }
    if (started) {
        outline.ensure(outline.nPoints, outline.nSegments + 1);
        if (!outline.pushSegment(OUTLINE_LINE_SEGMENT | OUTLINE_CONTOUR_END)) {
            outline.clear();
            return false;
        }
    }
    if (cbox.xMin > cbox.xMax || cbox.yMin > cbox.yMax) {
        zeroRect(cbox);
    }
    return true;
}
