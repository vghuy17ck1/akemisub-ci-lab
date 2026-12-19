const NONE = -1;
const BACKSLASH = 92;
const OPEN = 123;
export class EventCost {
    static BASE_MS = 0.05;
    // digits that a division by a power of ten turns into the same number as `Number` does
    static EXACT_DIGITS = 15;
    static POWERS_OF_TEN = [
        1, 10, 100, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15,
    ];
    track;
    // the styles do not change after parsing
    styles = [];
    // output pixels per script unit
    scale;
    number = 0;
    // what `scan` found in the last text: the value of the last such tag, NONE for no tag
    tagSize = NONE;
    tagScaleX = NONE;
    tagScaleY = NONE;
    tagBorder = NONE;
    tagAxisBorder = NONE;
    tagBlur = NONE;
    tagBe = NONE;
    glyphs = 0;
    points = 0;
    // the boxes of the drawings in the text, as width and height before the tag scales
    boxes = new Float64Array(64);
    boxCount = 0;
    /** Set by `estimate`: a \t of the event animates its scale, size, rotation or shear. */
    animatesShape = false;
    /** Set by `estimate`: the name of the last \fn, '' for the font of the style. */
    fontName = '';
    constructor(track, height) {
        this.track = track;
        this.scale = height / track.info.resolvedPlayResY;
    }
    estimate(ev) {
        const { events } = this.track;
        const style = this.style(events.style[ev]);
        this.scan(events.textOf(ev));
        const size = this.tagSize === NONE ? style.FontSize : this.tagSize;
        const scaleX = (this.tagScaleX === NONE ? style.ScaleX * 100 : this.tagScaleX) / 100;
        const scaleY = (this.tagScaleY === NONE ? style.ScaleY * 100 : this.tagScaleY) / 100;
        const border = this.scale *
            Math.max(this.tagBorder === NONE ? style.Outline : this.tagBorder, this.tagAxisBorder === NONE ? 0 : this.tagAxisBorder);
        const blur = this.scale *
            Math.max(this.tagBlur === NONE ? 0 : this.tagBlur, this.tagBe === NONE ? 0 : this.tagBe);
        const { glyphs, points } = this;
        let area = 0;
        let edge = 0;
        for (let box = 0; box < this.boxCount; box++) {
            const w = Math.min(this.boxes[2 * box] * scaleX * this.scale, 1920);
            const h = Math.min(this.boxes[2 * box + 1] * scaleY * this.scale, 1080);
            area += w * h;
            edge += w + h;
        }
        const em = Math.min(size * ((scaleX + scaleY) / 2) * this.scale, 1000);
        const glyphArea = (glyphs * (em + 2 * border) ** 2) / 1e4;
        return (EventCost.BASE_MS +
            0.024 * glyphs +
            (0.042 + 0.011 * blur) * glyphArea +
            (0.9 * glyphs * em * border) / 1e3 +
            0.004 * points +
            (0.8 * edge * border) / 1e3 +
            (blur > 0 ? (0.066 * area) / 1e4 : 0));
    }
    style(index) {
        let style = this.styles[index];
        if (!style) {
            style = this.track.styles.getRecord(index);
            this.styles[index] = style;
        }
        return style;
    }
    // One pass over the text: the tags that set sizes and borders, the characters that are drawn as
    // text and the numbers of the drawings. A "{" without a "}" after it ends the text.
    scan(text) {
        this.tagSize = NONE;
        this.tagScaleX = NONE;
        this.tagScaleY = NONE;
        this.tagBorder = NONE;
        this.tagAxisBorder = NONE;
        this.tagBlur = NONE;
        this.tagBe = NONE;
        this.glyphs = 0;
        this.points = 0;
        this.boxCount = 0;
        this.animatesShape = false;
        this.fontName = '';
        // script units per drawing unit, 0 outside a drawing
        let drawing = 0;
        let at = 0;
        while (at < text.length) {
            if (text.charCodeAt(at) === OPEN) {
                const close = text.indexOf('}', at + 1);
                if (close < 0)
                    return;
                drawing = this.scanBlock(text, at + 1, close, drawing);
                at = close + 1;
                continue;
            }
            // a text part ends where the next block starts, which is a "{" with a "}" after it
            const open = text.indexOf('{', at);
            const end = open >= 0 && text.indexOf('}', open + 1) >= 0 ? open : text.length;
            if (drawing === 0)
                this.glyphs += EventCost.countGlyphs(text, at, end);
            else
                this.scanDrawing(text, at, end, drawing);
            at = end;
        }
    }
    // The tags of the block `text[start, close)`. Returns the drawing scale after it.
    scanBlock(text, start, close, drawing) {
        let level = NONE;
        // where the last \t ends
        let animated = start;
        for (let at = text.indexOf('\\', start); at >= 0 && at < close; at = text.indexOf('\\', at + 1)) {
            if (text.startsWith('t(', at + 1))
                animated = EventCost.closingAt(text, at + 3, close);
            else if (at < animated && EventCost.isShapeTag(text, at + 1))
                this.animatesShape = true;
            if (text.startsWith('fn', at + 1))
                this.fontName = EventCost.nameAt(text, at + 3, close);
            else if (text.startsWith('fscx', at + 1))
                this.tagScaleX = this.valueAt(text, at + 5, this.tagScaleX);
            else if (text.startsWith('fscy', at + 1))
                this.tagScaleY = this.valueAt(text, at + 5, this.tagScaleY);
            else if (text.startsWith('fs', at + 1))
                this.tagSize = this.valueAt(text, at + 3, this.tagSize);
            else if (text.startsWith('bord', at + 1))
                this.tagBorder = this.valueAt(text, at + 5, this.tagBorder);
            else if (text.startsWith('xbord', at + 1) || text.startsWith('ybord', at + 1)) {
                this.tagAxisBorder = this.valueAt(text, at + 6, this.tagAxisBorder);
            }
            else if (text.startsWith('blur', at + 1))
                this.tagBlur = this.valueAt(text, at + 5, this.tagBlur);
            else if (text.startsWith('be', at + 1))
                this.tagBe = this.valueAt(text, at + 3, this.tagBe);
            else if (text.startsWith('p', at + 1))
                level = this.levelAt(text, at + 2, level);
        }
        if (level === NONE)
            return drawing;
        return level > 0 ? 2 ** (1 - level) : 0;
    }
    // Where the parenthesis opened before `at` closes, `end` when it does not.
    static closingAt(text, at, end) {
        let depth = 1;
        for (let i = at; i < end; i++) {
            const code = text.charCodeAt(i);
            if (code === 40)
                depth++;
            else if (code === 41 && --depth === 0)
                return i;
        }
        return end;
    }
    // \fsc, \fs with a size, \fr and \fax or \fay
    static isShapeTag(text, at) {
        if (text.startsWith('fsc', at) || text.startsWith('fr', at))
            return true;
        if (text.startsWith('fax', at) || text.startsWith('fay', at))
            return true;
        if (!text.startsWith('fs', at))
            return false;
        const next = text.charCodeAt(at + 2);
        return EventCost.isDigit(next) || next === 43 || next === 45;
    }
    static nameAt(text, at, close) {
        const next = text.indexOf('\\', at);
        const name = text.slice(at, next >= 0 && next < close ? next : close).trim();
        return name.startsWith('@') ? name.slice(1) : name;
    }
    // The number after a tag, or `previous` when there is none: digits, then "." and more digits.
    valueAt(text, at, previous) {
        const end = this.readDecimal(text, at);
        return end === at ? previous : this.number;
    }
    // The drawing level after \p: the digits that are not followed by a lowercase letter. The
    // digits give back their last one for it, as in the pattern this replaces.
    levelAt(text, at, previous) {
        let end = at;
        while (EventCost.isDigit(text.charCodeAt(end)))
            end++;
        if (end === at)
            return previous;
        const next = text.charCodeAt(end);
        if (next >= 97 && next <= 122) {
            end--;
            if (end === at)
                return previous;
        }
        return this.integer(text, at, end);
    }
    integer(text, from, to) {
        if (to - from > EventCost.EXACT_DIGITS)
            return Number(text.slice(from, to));
        let value = 0;
        for (let at = from; at < to; at++)
            value = value * 10 + (text.charCodeAt(at) - 48);
        return value;
    }
    // The end of the number at `at`, which is `at` when there is none. Its value is left in `number`.
    readDecimal(text, at) {
        let end = at;
        let digits = 0;
        let mantissa = 0;
        for (; EventCost.isDigit(text.charCodeAt(end)); end++) {
            mantissa = mantissa * 10 + (text.charCodeAt(end) - 48);
            digits++;
        }
        if (digits === 0)
            return at;
        let fraction = 0;
        if (text.charCodeAt(end) === 46) {
            for (end++; EventCost.isDigit(text.charCodeAt(end)); end++) {
                mantissa = mantissa * 10 + (text.charCodeAt(end) - 48);
                digits++;
                fraction++;
            }
        }
        this.number =
            digits > EventCost.EXACT_DIGITS
                ? Number(text.slice(at, end))
                : mantissa / EventCost.POWERS_OF_TEN[fraction];
        return end;
    }
    static isDigit(code) {
        return code >= 48 && code <= 57;
    }
    // The characters of `text[start, end)` that take room: not \N, \n, \h and not white space.
    static countGlyphs(text, start, end) {
        let count = 0;
        for (let at = start; at < end; at++) {
            const code = text.charCodeAt(at);
            if (code === BACKSLASH && at + 1 < end) {
                const next = text.charCodeAt(at + 1);
                if (next === 78 || next === 110 || next === 104) {
                    at++;
                    continue;
                }
            }
            if (!EventCost.isSpace(code))
                count++;
        }
        return count;
    }
    // the characters of `\s`
    static isSpace(code) {
        return (code === 32 ||
            (code >= 9 && code <= 13) ||
            code === 0xa0 ||
            code === 0x1680 ||
            (code >= 0x2000 && code <= 0x200a) ||
            code === 0x2028 ||
            code === 0x2029 ||
            code === 0x202f ||
            code === 0x205f ||
            code === 0x3000 ||
            code === 0xfeff);
    }
    // The numbers of a drawing in pairs, read in place as a drawing can be hundreds of KB. Adds its
    // box, in script units before the scales of the tags are known.
    scanDrawing(text, start, end, drawing) {
        let left = Number.POSITIVE_INFINITY;
        let top = Number.POSITIVE_INFINITY;
        let right = Number.NEGATIVE_INFINITY;
        let bottom = Number.NEGATIVE_INFINITY;
        let x = 0;
        let odd = false;
        for (let at = start; at < end;) {
            const stop = this.readNumber(text, at);
            if (stop === at) {
                at++;
                continue;
            }
            const value = this.number;
            at = stop;
            if (odd) {
                left = Math.min(left, x);
                right = Math.max(right, x);
                top = Math.min(top, value);
                bottom = Math.max(bottom, value);
                this.points++;
            }
            else {
                x = value;
            }
            odd = !odd;
        }
        if (right < left)
            return;
        if (2 * this.boxCount + 2 > this.boxes.length) {
            const grown = new Float64Array(2 * this.boxes.length);
            grown.set(this.boxes);
            this.boxes = grown;
        }
        this.boxes[2 * this.boxCount] = (right - left) * drawing;
        this.boxes[2 * this.boxCount + 1] = (bottom - top) * drawing;
        this.boxCount++;
    }
    // The end of the number at `at`, which is `at` when there is none. Its value is left in `number`.
    readNumber(text, at) {
        let i = at;
        const negative = text.charCodeAt(i) === 45;
        if (negative)
            i++;
        const first = i;
        let value = 0;
        for (; i < text.length; i++) {
            const digit = text.charCodeAt(i) - 48;
            if (digit < 0 || digit > 9)
                break;
            value = value * 10 + digit;
        }
        if (i === first)
            return at;
        if (text.charCodeAt(i) === 46) {
            let scale = 0.1;
            for (i++; i < text.length; i++) {
                const digit = text.charCodeAt(i) - 48;
                if (digit < 0 || digit > 9)
                    break;
                value += digit * scale;
                scale /= 10;
            }
        }
        this.number = negative ? -value : value;
        return i;
    }
}
