// CFF and CFF2 outlines scaled as FreeType's CFF driver does without hinting. The charstring
// interpreter and scaling follow read-fonts and skrifa (fontations, MIT), which match FreeType.
import { malformed } from '../errors.js';
import { mulDiv, mulFix } from '../fixed.js';
import { TAG_CUBIC, TAG_ON } from '../outline.js';
import { tag } from '../tag.js';
import { CffIndex, combineMatrix, findEntry, normalizeMatrix, parseDict, readFontMatrix, } from './parse.js';
const OP_CHARSET = 15;
const OP_CHARSTRINGS = 17;
const OP_PRIVATE = 18;
const OP_SUBRS = 19;
const OP_DEFAULT_WIDTH = 20;
const OP_NOMINAL_WIDTH = 21;
const OP_VSINDEX = 22;
const OP_VSTORE = 24;
const OP_FONT_MATRIX = 1207;
const OP_ROS = 1230;
const OP_FDARRAY = 1236;
const OP_FDSELECT = 1237;
const MAX_STACK = 513;
const MAX_NESTING = 10;
const MAX_OPERATIONS = 1_000_000;
export class CffOutlines {
    cff2;
    isCid;
    view;
    base;
    end;
    table;
    upem;
    charStrings;
    globalSubrs;
    fdArray;
    fdSelect;
    charset;
    vstore;
    topMatrix;
    subfonts;
    evaluator;
    constructor(face, cff2) {
        this.cff2 = cff2;
        this.table = cff2 ? 'CFF2' : 'CFF ';
        this.view = face.view;
        this.upem = face.unitsPerEm;
        const t = tag(cff2 ? 'CFF2' : 'CFF ');
        this.base = face.tableOffset(t);
        this.end = this.base + face.tableLength(t);
        const v = this.view;
        const base = this.base;
        if (this.end - base < 5)
            throw malformed(this.table, 'header is truncated');
        const headerSize = v.getUint8(base + 2);
        let top;
        let globalAt;
        if (cff2) {
            const topLength = v.getUint16(base + 3);
            const topStart = base + headerSize;
            if (topStart + topLength > this.end)
                throw malformed(this.table, 'Top DICT is truncated');
            top = parseDict(v, topStart, topStart + topLength, this.table, () => 0);
            globalAt = topStart + topLength;
        }
        else {
            const names = new CffIndex(v, base + headerSize, false, this.table);
            const tops = new CffIndex(v, names.end, false, this.table);
            if (tops.count === 0)
                throw malformed(this.table, 'no Top DICT');
            top = parseDict(v, tops.start(0), tops.stop(0), this.table, () => 0);
            const strings = new CffIndex(v, tops.end, false, this.table);
            globalAt = strings.end;
        }
        this.globalSubrs = new CffIndex(v, globalAt, cff2, this.table);
        const cs = findEntry(top, OP_CHARSTRINGS);
        if (!cs)
            throw malformed(this.table, 'no CharStrings');
        this.charStrings = new CffIndex(v, base + (cs.ints[0] ?? 0), cff2, this.table);
        const fdArray = findEntry(top, OP_FDARRAY);
        this.fdArray = fdArray
            ? new CffIndex(v, base + (fdArray.ints[0] ?? 0), cff2, this.table)
            : undefined;
        const fdSelect = findEntry(top, OP_FDSELECT);
        this.fdSelect = fdSelect ? base + (fdSelect.ints[0] ?? 0) : -1;
        this.isCid = findEntry(top, OP_ROS) !== undefined;
        this.charset = findEntry(top, OP_CHARSET)?.ints[0] ?? 0;
        const vstore = findEntry(top, OP_VSTORE);
        // The VariationStore starts with a 16-bit length.
        this.vstore = vstore ? base + (vstore.ints[0] ?? 0) + 2 : -1;
        const matrix = findEntry(top, OP_FONT_MATRIX);
        const parsed = matrix ? readFontMatrix(v, matrix, this.end, this.table) : undefined;
        this.topMatrix = parsed ? normalizeMatrix(parsed) : undefined;
        const count = this.fdArray ? this.fdArray.count : 1;
        this.subfonts = new Array(count);
        if (!this.fdArray)
            this.subfonts[0] = this.readSubfont(top, false);
        this.evaluator = new Evaluator(this);
    }
    get glyphCount() {
        return this.charStrings.count;
    }
    /** Region count of an ItemVariationData in the CFF2 VariationStore. */
    regionCount(vsindex) {
        if (this.vstore < 0)
            return 0;
        const v = this.view;
        const count = v.getUint16(this.vstore + 6);
        if (vsindex >= count)
            throw malformed(this.table, `vsindex ${vsindex} out of range`);
        const data = this.vstore + v.getUint32(this.vstore + 8 + vsindex * 4);
        return v.getUint16(data + 4);
    }
    load(glyph, xScale, yScale, out) {
        this.run(glyph, xScale, yScale, out);
    }
    /** Charstring width (CFF only) in font units as 16.16, or the Private DICT default. */
    width(glyph) {
        const sub = this.subfont(glyph);
        const e = this.evaluator;
        this.run(glyph, 0x10000, 0x10000, undefined);
        return e.haveWidth ? (e.width + sub.nominalWidth) | 0 : sub.defaultWidth;
    }
    run(glyph, xScale, yScale, out) {
        if (!(glyph >= 0 && glyph < this.charStrings.count))
            return;
        const sub = this.subfont(glyph);
        let sx = xScale;
        let sy = yScale;
        let matrix = this.topMatrix;
        if (this.fdArray) {
            matrix =
                this.topMatrix && sub.matrix
                    ? combineMatrix(this.topMatrix, sub.matrix)
                    : (this.topMatrix ?? (sub.matrix ? normalizeMatrix(sub.matrix) : undefined));
        }
        let m;
        if (matrix) {
            // cffgload.c: rescale when the matrix units per em differ from head.
            if (matrix.scale !== this.upem) {
                sx = mulDiv(sx, this.upem, matrix.scale);
                sy = mulDiv(sy, this.upem, matrix.scale);
            }
            const mm = matrix.m;
            const identity = mm[0] === 0x10000 &&
                mm[1] === 0 &&
                mm[2] === 0 &&
                mm[3] === 0x10000 &&
                mm[4] === 0 &&
                mm[5] === 0;
            if (!identity)
                m = mm;
        }
        this.evaluator.start(sub, sx, sy, m, out);
        this.evaluator.evaluate(this.charStrings.start(glyph), this.charStrings.stop(glyph));
    }
    subfont(glyph) {
        const fd = this.fdArray ? this.fdIndex(glyph) : 0;
        let sub = this.subfonts[fd];
        if (!sub) {
            const fdArray = this.fdArray;
            if (!fdArray || fd >= fdArray.count)
                throw malformed(this.table, `bad FD index ${fd}`);
            const dict = parseDict(this.view, fdArray.start(fd), fdArray.stop(fd), this.table, () => 0);
            sub = this.readSubfont(dict, true);
            this.subfonts[fd] = sub;
        }
        return sub;
    }
    get globals() {
        return this.globalSubrs;
    }
    get dataView() {
        return this.view;
    }
    /** seac: glyph for a Standard Encoding code, or -1. CID fonts use the code as the glyph. */
    seacGlyph(code) {
        if (this.isCid)
            return code < this.charStrings.count ? code : -1;
        const sid = code >= 0 && code < 256 ? STANDARD_ENCODING[code] : 0;
        if (sid === 0)
            return -1;
        if (this.charset === 0)
            return sid < this.charStrings.count ? sid : -1;
        if (this.charset < 3)
            return -1;
        const v = this.view;
        const at = this.base + this.charset;
        const format = v.getUint8(at);
        const n = this.charStrings.count;
        if (format === 0) {
            for (let g = 1; g < n; g++)
                if (v.getUint16(at + 1 + (g - 1) * 2) === sid)
                    return g;
            return -1;
        }
        let g = 1;
        let p = at + 1;
        while (g < n) {
            const first = v.getUint16(p);
            const left = format === 1 ? v.getUint8(p + 2) : v.getUint16(p + 2);
            p += format === 1 ? 3 : 4;
            if (sid >= first && sid <= first + left)
                return g + (sid - first);
            g += left + 1;
        }
        return -1;
    }
    glyphCharstring(glyph, out) {
        out[0] = this.charStrings.start(glyph);
        out[1] = this.charStrings.stop(glyph);
    }
    fdIndex(glyph) {
        if (this.fdSelect < 0)
            return 0;
        const v = this.view;
        const at = this.fdSelect;
        const format = v.getUint8(at);
        if (format === 0)
            return v.getUint8(at + 1 + glyph);
        if (format === 3 || format === 4) {
            const wide = format === 4;
            const count = wide ? v.getUint32(at + 1) : v.getUint16(at + 1);
            const ranges = at + (wide ? 5 : 3);
            const size = wide ? 6 : 3;
            let lo = 0;
            let hi = count - 1;
            while (lo <= hi) {
                const mid = (lo + hi) >> 1;
                const r = ranges + mid * size;
                const first = wide ? v.getUint32(r) : v.getUint16(r);
                const next = wide ? v.getUint32(r + size) : v.getUint16(r + size);
                if (glyph < first)
                    hi = mid - 1;
                else if (glyph >= next)
                    lo = mid + 1;
                else
                    return wide ? v.getUint16(r + 4) : v.getUint8(r + 2);
            }
            return 0;
        }
        throw malformed(this.table, `FDSelect format ${format}`);
    }
    readSubfont(dict, isFontDict) {
        const v = this.view;
        const priv = findEntry(dict, OP_PRIVATE);
        let subrs;
        let defaultWidth = 0;
        let nominalWidth = 0;
        let vsindex = 0;
        if (priv && priv.ints.length >= 2) {
            const size = priv.ints[0];
            const start = this.base + priv.ints[1];
            if (start + size > this.end)
                throw malformed(this.table, 'Private DICT is truncated');
            let currentVs = 0;
            const entries = parseDict(v, start, start + size, this.table, () => this.regionCount(currentVs));
            for (const e of entries) {
                if (e.op === OP_VSINDEX)
                    currentVs = e.ints[0] ?? 0;
            }
            vsindex = currentVs;
            const s = findEntry(entries, OP_SUBRS);
            if (s && s.ints[0])
                subrs = new CffIndex(v, start + s.ints[0], this.cff2, this.table);
            defaultWidth = findEntry(entries, OP_DEFAULT_WIDTH)?.fixed[0] ?? 0;
            nominalWidth = findEntry(entries, OP_NOMINAL_WIDTH)?.fixed[0] ?? 0;
        }
        let matrix;
        if (isFontDict) {
            const fm = findEntry(dict, OP_FONT_MATRIX);
            matrix = fm ? readFontMatrix(v, fm, this.end, this.table) : undefined;
        }
        return { subrs, defaultWidth, nominalWidth, vsindex, matrix };
    }
}
// Builds FreeType's outline: drops degenerate lines and moves (pshints.c, read-fonts NopFilterSink)
// and a closing point that repeats the first one (ps_builder_close_contour).
class OutlineBuilder {
    out;
    pendingMove = false;
    open = false;
    startX = 0;
    startY = 0;
    lastX = 0;
    lastY = 0;
    contourStart = 0;
    reset(out) {
        this.out = out;
        this.pendingMove = false;
        this.open = false;
    }
    moveTo(x, y) {
        this.pendingMove = true;
        this.lastX = x;
        this.lastY = y;
    }
    lineTo(x, y) {
        if (x === this.lastX && y === this.lastY)
            return;
        this.flushMove();
        this.out?.push(x, y, TAG_ON);
        this.lastX = x;
        this.lastY = y;
    }
    curveTo(x1, y1, x2, y2, x, y) {
        this.flushMove();
        const out = this.out;
        if (out) {
            out.push(x1, y1, TAG_CUBIC);
            out.push(x2, y2, TAG_CUBIC);
            out.push(x, y, TAG_ON);
        }
        this.lastX = x;
        this.lastY = y;
    }
    close() {
        this.pendingMove = false;
        if (!this.open)
            return;
        this.open = false;
        const out = this.out;
        if (!out)
            return;
        const last = out.pointCount - 1;
        if (last > this.contourStart) {
            const first = this.contourStart;
            if (out.x[first] === out.x[last] &&
                out.y[first] === out.y[last] &&
                out.tags[last] === TAG_ON) {
                out.pointCount--;
            }
        }
        if (out.pointCount - 1 === this.contourStart) {
            // A contour of one point is dropped.
            out.pointCount--;
            return;
        }
        out.endContour();
    }
    flushMove() {
        if (!this.pendingMove)
            return;
        this.pendingMove = false;
        this.open = true;
        this.startX = this.lastX;
        this.startY = this.lastY;
        if (this.out) {
            this.contourStart = this.out.pointCount;
            this.out.push(this.startX, this.startY, TAG_ON);
        }
    }
}
// Point modes for curve arguments, as in read-fonts.
const Mode = {
    DxDy: 0,
    XDy: 1,
    DxY: 2,
    DxInitialY: 3,
    DLargerCoordDist: 4,
    DxMaybeDy: 5,
    MaybeDxDy: 6,
};
class Evaluator {
    font;
    view;
    values = new Int32Array(MAX_STACK);
    isFixed = new Uint8Array(MAX_STACK);
    storage = new Int32Array(32);
    builder = new OutlineBuilder();
    range = new Int32Array(2);
    top = 0;
    stackIx = 0;
    x = 0;
    y = 0;
    open = false;
    seenWidth = false;
    haveWidth = false;
    width = 0;
    stemCount = 0;
    inSeac = false;
    ops = 0;
    vsindex = 0;
    sub;
    sx = 0x10000;
    sy = 0x10000;
    matrix;
    cff2;
    constructor(font) {
        this.font = font;
        this.view = font.dataView;
        this.cff2 = font.cff2;
    }
    start(sub, sx, sy, matrix, out) {
        this.sub = sub;
        this.sx = sx;
        this.sy = sy;
        this.matrix = matrix;
        this.builder.reset(out);
        this.top = 0;
        this.stackIx = 0;
        this.x = 0;
        this.y = 0;
        this.open = false;
        this.seenWidth = false;
        this.haveWidth = false;
        this.width = 0;
        this.stemCount = 0;
        this.inSeac = false;
        this.ops = 0;
        this.vsindex = sub.vsindex;
        this.storage.fill(0);
    }
    evaluate(start, end) {
        const sawEndchar = this.run(start, end, 0);
        // FreeType simulates endchar for charstrings that lack one.
        if (!sawEndchar)
            this.endchar(0);
        if (this.open)
            this.builder.close();
    }
    // Returns true when endchar was seen.
    run(start, end, depth) {
        if (depth > MAX_NESTING)
            throw malformed('CFF ', 'subroutines nest too deep');
        const v = this.view;
        let p = start;
        while (p < end) {
            if (++this.ops > MAX_OPERATIONS)
                throw malformed('CFF ', 'charstring runs too long');
            const b0 = v.getUint8(p++);
            if (b0 === 28) {
                if (p + 2 > end)
                    throw malformed('CFF ', 'charstring is truncated');
                this.push(v.getInt16(p), false);
                p += 2;
            }
            else if (b0 >= 32 && b0 <= 246) {
                this.push(b0 - 139, false);
            }
            else if (b0 >= 247 && b0 <= 250) {
                if (p >= end)
                    throw malformed('CFF ', 'charstring is truncated');
                this.push((b0 - 247) * 256 + v.getUint8(p++) + 108, false);
            }
            else if (b0 >= 251 && b0 <= 254) {
                if (p >= end)
                    throw malformed('CFF ', 'charstring is truncated');
                this.push(-(b0 - 251) * 256 - v.getUint8(p++) - 108, false);
            }
            else if (b0 === 255) {
                if (p + 4 > end)
                    throw malformed('CFF ', 'charstring is truncated');
                this.push(v.getInt32(p), true);
                p += 4;
            }
            else {
                let op = b0;
                if (b0 === 12) {
                    if (p >= end)
                        throw malformed('CFF ', 'charstring is truncated');
                    op = 1200 + v.getUint8(p++);
                }
                const r = this.operator(op, p, end, depth);
                if (r === STOP_ENDCHAR)
                    return true;
                if (r === STOP_RETURN)
                    return false;
                p = r;
            }
        }
        return false;
    }
    // Returns the next position, or a STOP value.
    operator(op, p, end, depth) {
        switch (op) {
            case 1:
            case 3:
            case 18:
            case 23: {
                // hstem, vstem, hstemhm, vstemhm
                let len = this.top;
                if (len & 1 && !this.seenWidth) {
                    this.readWidth();
                    len--;
                }
                this.seenWidth = true;
                this.stemCount += len >> 1;
                this.clear();
                return p;
            }
            case 19:
            case 20: {
                // hintmask, cntrmask: arguments are an implied vstemhm.
                let len = this.top;
                if (len & 1 && !this.seenWidth) {
                    this.readWidth();
                    len--;
                }
                this.seenWidth = true;
                this.stemCount += len >> 1;
                const bytes = (this.stemCount + 7) >> 3;
                if (p + bytes > end)
                    throw malformed('CFF ', 'hint mask is truncated');
                this.clear();
                return p + bytes;
            }
            case 21: // rmoveto
                if (this.top > 2 && !this.seenWidth)
                    this.readWidth();
                this.seenWidth = true;
                this.x = (this.x + this.fixedAt(this.top - 2)) | 0;
                this.y = (this.y + this.fixedAt(this.top - 1)) | 0;
                this.moveTo();
                this.clear();
                return p;
            case 22: // hmoveto
            case 4: // vmoveto
                if (this.top > 1 && !this.seenWidth)
                    this.readWidth();
                this.seenWidth = true;
                if (op === 22)
                    this.x = (this.x + this.fixedAt(this.top - 1)) | 0;
                else
                    this.y = (this.y + this.fixedAt(this.top - 1)) | 0;
                this.moveTo();
                this.clear();
                return p;
            case 5: // rlineto
                for (let i = 0; i < this.top; i += 2) {
                    this.x = (this.x + this.argAt(i)) | 0;
                    this.y = (this.y + this.argAt(i + 1)) | 0;
                    this.line();
                }
                this.clear();
                return p;
            case 6: // hlineto
            case 7: {
                // vlineto
                let isX = op === 6;
                for (let i = 0; i < this.top; i++) {
                    if (isX)
                        this.x = (this.x + this.fixedAt(i)) | 0;
                    else
                        this.y = (this.y + this.fixedAt(i)) | 0;
                    isX = !isX;
                    this.line();
                }
                this.clear();
                return p;
            }
            case 8: // rrcurveto
            case 24: // rcurveline
                while (this.top - this.stackIx >= 6)
                    this.curves3(Mode.DxDy, Mode.DxDy, Mode.DxDy, false);
                if (op === 24) {
                    this.x = (this.x + this.argAt(this.stackIx)) | 0;
                    this.y = (this.y + this.argAt(this.stackIx + 1)) | 0;
                    this.line();
                }
                this.clear();
                return p;
            case 25: // rlinecurve
                while (this.top - this.stackIx > 6) {
                    this.x = (this.x + this.argAt(this.stackIx)) | 0;
                    this.y = (this.y + this.argAt(this.stackIx + 1)) | 0;
                    this.line();
                    this.stackIx += 2;
                }
                while (this.top - this.stackIx >= 6)
                    this.curves3(Mode.DxDy, Mode.DxDy, Mode.DxDy, false);
                this.clear();
                return p;
            case 26: // vvcurveto
            case 27: {
                // hhcurveto
                const count = this.top & ~2;
                this.stackIx = this.top - count;
                while (this.stackIx < count) {
                    if ((count - this.stackIx) & 1) {
                        if (op === 26)
                            this.x = (this.x + this.fixedAt(this.stackIx)) | 0;
                        else
                            this.y = (this.y + this.fixedAt(this.stackIx)) | 0;
                        this.stackIx++;
                    }
                    if (op === 26)
                        this.curves3(Mode.XDy, Mode.DxDy, Mode.XDy, false);
                    else
                        this.curves3(Mode.DxY, Mode.DxDy, Mode.DxY, false);
                }
                this.clear();
                return p;
            }
            case 30: // vhcurveto
            case 31: {
                // hvcurveto
                const count = this.top & ~2;
                let horizontal = op === 31;
                this.stackIx = this.top - count;
                while (this.stackIx < count) {
                    const last = count - this.stackIx === 5;
                    if (horizontal)
                        this.curves3(Mode.DxY, Mode.DxDy, Mode.MaybeDxDy, last);
                    else
                        this.curves3(Mode.XDy, Mode.DxDy, Mode.DxMaybeDy, last);
                    horizontal = !horizontal;
                }
                this.clear();
                return p;
            }
            case 10: // callsubr
            case 29: {
                // callgsubr
                const index = this.popInt();
                const subrs = op === 10 ? this.sub.subrs : this.font.globals;
                if (!subrs)
                    throw malformed('CFF ', 'callsubr without Subrs');
                const n = subrs.count;
                const bias = n < 1240 ? 107 : n < 33900 ? 1131 : 32768;
                const i = index + bias;
                if (i < 0 || i >= n)
                    throw malformed('CFF ', `subroutine ${index} out of range`);
                if (this.run(subrs.start(i), subrs.stop(i), depth + 1))
                    return STOP_ENDCHAR;
                return p;
            }
            case 11: // return
                return STOP_RETURN;
            case 14: // endchar
                this.endchar(depth);
                return STOP_ENDCHAR;
            case 15: // vsindex
                if (this.cff2)
                    this.vsindex = this.popInt();
                return p;
            case 16: // blend
                if (this.cff2)
                    this.blend();
                return p;
            case 1235: // flex
                this.curves3(Mode.DxDy, Mode.DxDy, Mode.DxDy, false);
                this.curves3(Mode.DxDy, Mode.DxDy, Mode.DxDy, false);
                this.clear();
                return p;
            case 1234: // hflex
                this.curves6(Mode.DxY, Mode.DxDy, Mode.DxY, Mode.DxY, Mode.DxInitialY, Mode.DxY);
                this.clear();
                return p;
            case 1236: // hflex1
                this.curves6(Mode.DxDy, Mode.DxDy, Mode.DxY, Mode.DxY, Mode.DxDy, Mode.DxInitialY);
                this.clear();
                return p;
            case 1237: // flex1
                this.curves6(Mode.DxDy, Mode.DxDy, Mode.DxDy, Mode.DxDy, Mode.DxDy, Mode.DLargerCoordDist);
                this.clear();
                return p;
            case 1200: // dotsection
                return p;
            default:
                if (op > 1200 && this.arithmetic(op))
                    return p;
                // FreeType ignores reserved operators and clears the stack.
                this.clear();
                return p;
        }
    }
    // Deprecated Type 2 arithmetic, storage and stack operators, which FreeType still runs.
    arithmetic(op) {
        switch (op) {
            case 1203: // and
            case 1204: // or
            case 1215: {
                // eq
                const b = this.popFixed();
                const a = this.popFixed();
                const r = op === 1203 ? a !== 0 && b !== 0 : op === 1204 ? a !== 0 || b !== 0 : a === b;
                this.push(r ? 1 : 0, false);
                return true;
            }
            case 1205: // not
                this.push(this.popFixed() === 0 ? 1 : 0, false);
                return true;
            case 1209: // abs
            case 1214: {
                // neg
                const a = this.popFixed();
                const r = a < -0x7fffffff ? 0x7fffffff : op === 1209 ? Math.abs(a) : -a;
                this.push(r | 0, true);
                return true;
            }
            case 1210: // add
            case 1211: {
                // sub
                const b = this.popFixed();
                const a = this.popFixed();
                this.push(op === 1210 ? (a + b) | 0 : (a - b) | 0, true);
                return true;
            }
            case 1212: {
                // div
                const bi = this.pop();
                const ai = this.pop();
                const a = this.fixedAt(ai);
                const b = this.fixedAt(bi);
                this.push(fixedDiv(a, b), true);
                return true;
            }
            case 1224: {
                // mul
                const b = this.popFixed();
                const a = this.popFixed();
                this.push(mulFix(a, b) | 0, true);
                return true;
            }
            case 1226: // sqrt
                this.push(fixedSqrt(this.popFixed()), true);
                return true;
            case 1218: // drop
                this.pop();
                return true;
            case 1227: {
                // dup
                const i = this.pop();
                const value = this.values[i];
                const fixed = this.isFixed[i];
                this.push(value, fixed === 1);
                this.push(value, fixed === 1);
                return true;
            }
            case 1228: // exch
                if (this.top < 2)
                    throw malformed('CFF ', 'exch on a short stack');
                this.swap(this.top - 1, this.top - 2);
                return true;
            case 1229: {
                // index
                const index = this.popInt();
                const len = this.top;
                if (len > 0) {
                    const from = index < 0 ? len - 1 : index >= len ? 0 : len - 1 - index;
                    this.push(this.values[from], this.isFixed[from] === 1);
                }
                return true;
            }
            case 1230: {
                // roll
                const shift = this.popInt();
                const count = this.popInt();
                this.roll(count, shift);
                return true;
            }
            case 1220: {
                // put
                const index = this.popInt();
                const value = this.popFixed();
                if (index >= 0 && index < 32)
                    this.storage[index] = value;
                return true;
            }
            case 1221: {
                // get
                const index = this.popInt();
                if (index >= 0 && index < 32)
                    this.push(this.storage[index], true);
                return true;
            }
            case 1222: {
                // ifelse
                const c2 = this.popFixed();
                const c1 = this.popFixed();
                const b = this.popFixed();
                const a = this.popFixed();
                this.push(c1 <= c2 ? a : b, true);
                return true;
            }
            default:
                return false;
        }
    }
    endchar(depth) {
        const len = this.top;
        if ((len === 1 || len === 5) && !this.seenWidth)
            this.readWidth();
        this.seenWidth = true;
        if (len > 1)
            this.seac(depth);
    }
    // Implicit seac from endchar: accent first, then base, each with fresh hints.
    seac(depth) {
        if (this.inSeac)
            throw malformed('CFF ', 'nested seac');
        this.inSeac = true;
        const accentCode = this.popInt();
        const baseCode = this.popInt();
        const dy = this.popFixed();
        const dx = this.popFixed();
        const baseGlyph = this.font.seacGlyph(baseCode);
        const accentGlyph = this.font.seacGlyph(accentCode);
        if (baseGlyph < 0 || accentGlyph < 0)
            throw malformed('CFF ', 'seac component is missing');
        const x0 = this.x;
        const y0 = this.y;
        const seenWidth = this.seenWidth;
        const haveWidth = this.haveWidth;
        const width = this.width;
        const range = this.range;
        // Accent at (dx, dy).
        this.clear();
        this.seenWidth = false;
        this.stemCount = 0;
        this.x = dx;
        this.y = dy;
        this.font.glyphCharstring(accentGlyph, range);
        this.run(range[0], range[1], depth + 1);
        // Base at the current point.
        this.clear();
        this.seenWidth = false;
        this.stemCount = 0;
        this.x = x0;
        this.y = y0;
        this.font.glyphCharstring(baseGlyph, range);
        this.run(range[0], range[1], depth + 1);
        this.seenWidth = seenWidth;
        this.haveWidth = haveWidth;
        this.width = width;
        this.inSeac = false;
    }
    blend() {
        const n = this.popInt();
        const regions = this.font.regionCount(this.vsindex);
        const operands = n * (regions + 1);
        if (n < 0 || n > this.top || this.top < operands)
            throw malformed('CFF2', 'bad blend');
        // Deltas are zero at the default instance; keep the n default values.
        const start = this.top - operands;
        for (let i = start; i < start + n; i++) {
            if (!this.isFixed[i]) {
                this.values[i] = this.values[i] << 16;
                this.isFixed[i] = 1;
            }
        }
        this.top = start + n;
    }
    moveTo() {
        if (this.open)
            this.builder.close();
        this.open = true;
        this.builder.moveTo(this.tx(this.x, this.y), this.ty(this.x, this.y));
    }
    ensureOpen() {
        if (!this.open) {
            this.open = true;
            this.builder.moveTo(this.tx(0, 0), this.ty(0, 0));
        }
    }
    line() {
        this.ensureOpen();
        this.builder.lineTo(this.tx(this.x, this.y), this.ty(this.x, this.y));
    }
    curves3(a, b, c, last) {
        const x0 = this.x;
        const y0 = this.y;
        this.ensureOpen();
        this.step(a, x0, y0, last);
        const x1 = this.x;
        const y1 = this.y;
        this.step(b, x0, y0, last);
        const x2 = this.x;
        const y2 = this.y;
        this.step(c, x0, y0, last);
        this.builder.curveTo(this.tx(x1, y1), this.ty(x1, y1), this.tx(x2, y2), this.ty(x2, y2), this.tx(this.x, this.y), this.ty(this.x, this.y));
    }
    // The flex family: two curves whose modes may refer to the starting point.
    curves6(a, b, c, d, e, f) {
        const x0 = this.x;
        const y0 = this.y;
        this.ensureOpen();
        const pts = FLEX_POINTS;
        const modes = FLEX_MODES;
        modes[0] = a;
        modes[1] = b;
        modes[2] = c;
        modes[3] = d;
        modes[4] = e;
        modes[5] = f;
        for (let i = 0; i < 6; i++) {
            this.step(modes[i], x0, y0, false);
            pts[i * 2] = this.x;
            pts[i * 2 + 1] = this.y;
        }
        for (let k = 0; k < 2; k++) {
            const o = k * 6;
            this.builder.curveTo(this.tx(pts[o], pts[o + 1]), this.ty(pts[o], pts[o + 1]), this.tx(pts[o + 2], pts[o + 3]), this.ty(pts[o + 2], pts[o + 3]), this.tx(pts[o + 4], pts[o + 5]), this.ty(pts[o + 4], pts[o + 5]));
        }
    }
    step(mode, x0, y0, last) {
        const i = this.stackIx;
        switch (mode) {
            case Mode.DxDy:
                this.x = (this.x + this.fixedAt(i)) | 0;
                this.y = (this.y + this.fixedAt(i + 1)) | 0;
                this.stackIx += 2;
                return;
            case Mode.XDy:
                this.y = (this.y + this.fixedAt(i)) | 0;
                this.stackIx += 1;
                return;
            case Mode.DxY:
                this.x = (this.x + this.fixedAt(i)) | 0;
                this.stackIx += 1;
                return;
            case Mode.DxInitialY:
                this.x = (this.x + this.fixedAt(i)) | 0;
                this.y = y0;
                this.stackIx += 1;
                return;
            case Mode.DLargerCoordDist: {
                const delta = this.fixedAt(i);
                if (Math.abs(this.x - x0) > Math.abs(this.y - y0)) {
                    this.x = (this.x + delta) | 0;
                    this.y = y0;
                }
                else {
                    this.y = (this.y + delta) | 0;
                    this.x = x0;
                }
                this.stackIx += 1;
                return;
            }
            case Mode.DxMaybeDy:
                this.x = (this.x + this.fixedAt(i)) | 0;
                if (last)
                    this.y = (this.y + this.fixedAt(i + 1)) | 0;
                this.stackIx += last ? 2 : 1;
                return;
            case Mode.MaybeDxDy:
                this.y = (this.y + this.fixedAt(i)) | 0;
                if (last)
                    this.x = (this.x + this.fixedAt(i + 1)) | 0;
                this.stackIx += last ? 2 : 1;
                return;
        }
    }
    // read-fonts TransformSink: round to font units as FreeType's psft.c/psobjs.c do, apply the
    // font matrix, then scale to the output units.
    tx(x, y) {
        const bx = mulFix(x, 0x400) >> 10;
        let cx = bx;
        const m = this.matrix;
        if (m) {
            const by = mulFix(y, 0x400) >> 10;
            cx = (mulFix(bx, m[0]) + mulFix(by, m[2]) + m[4]) | 0;
        }
        return mulFix(cx, this.sx);
    }
    ty(x, y) {
        const by = mulFix(y, 0x400) >> 10;
        let cy = by;
        const m = this.matrix;
        if (m) {
            const bx = mulFix(x, 0x400) >> 10;
            cy = (mulFix(bx, m[1]) + mulFix(by, m[3]) + m[5]) | 0;
        }
        return mulFix(cy, this.sy);
    }
    readWidth() {
        this.width = this.fixedAt(0);
        this.seenWidth = true;
        this.haveWidth = true;
    }
    push(value, fixed) {
        if (this.top === MAX_STACK)
            throw malformed('CFF ', 'operand stack overflow');
        this.values[this.top] = value;
        this.isFixed[this.top] = fixed ? 1 : 0;
        this.top++;
    }
    pop() {
        if (this.top > 0)
            this.top--;
        return this.top;
    }
    popInt() {
        const i = this.pop();
        if (this.isFixed[i])
            throw malformed('CFF ', 'expected an integer operand');
        return i < MAX_STACK ? this.values[i] : 0;
    }
    popFixed() {
        return this.fixedAt(this.pop());
    }
    // Like read-fonts, reads past the top of the stack return stale values on malformed input.
    fixedAt(i) {
        if (i < 0 || i >= MAX_STACK)
            return 0;
        const v = this.values[i];
        return this.isFixed[i] ? v : (v << 16) | 0;
    }
    // read-fonts fixed_array: zero past the top.
    argAt(i) {
        return i < this.top ? this.fixedAt(i) : 0;
    }
    swap(a, b) {
        const v = this.values[a];
        const f = this.isFixed[a];
        this.values[a] = this.values[b];
        this.isFixed[a] = this.isFixed[b];
        this.values[b] = v;
        this.isFixed[b] = f;
    }
    roll(count, shift) {
        if (count < 2)
            return;
        if (count > this.top)
            throw malformed('CFF ', 'roll past the stack');
        const offset = this.top - count;
        const n = count;
        shift = shift < 0 ? -(-shift % n) : shift % n;
        if (shift === 0)
            return;
        let startIdx = -1;
        let idx = -1;
        let lastV = 0;
        let lastF = 0;
        for (let k = 0; k < count; k++) {
            if (startIdx === idx) {
                startIdx++;
                idx = startIdx;
                lastV = this.values[offset + idx];
                lastF = this.isFixed[offset + idx];
            }
            idx += shift;
            if (idx >= n)
                idx -= n;
            else if (idx < 0)
                idx += n;
            const u = offset + idx;
            const tv = this.values[u];
            const tf = this.isFixed[u];
            this.values[u] = lastV;
            this.isFixed[u] = lastF;
            lastV = tv;
            lastF = tf;
        }
    }
    clear() {
        this.top = 0;
        this.stackIx = 0;
    }
}
const STOP_ENDCHAR = -1;
const STOP_RETURN = -2;
const FLEX_POINTS = new Int32Array(12);
const FLEX_MODES = [Mode.DxDy, Mode.DxDy, Mode.DxDy, Mode.DxDy, Mode.DxDy, Mode.DxDy];
// Fixed division as FT_DivFix with 32-bit wrap.
function fixedDiv(a, b) {
    const negative = a < 0 !== b < 0;
    const au = Math.abs(a);
    const bu = Math.abs(b);
    const q = bu === 0 ? 0x7fffffff : Math.floor((au * 65536 + Math.floor(bu / 2)) / bu) >>> 0;
    return negative ? -q | 0 : q | 0;
}
// psintrp.c sqrt: Babylonian method on 16.16.
function fixedSqrt(value) {
    if (value <= 0)
        return 0;
    let root = value < 10 ? value : value >> 1;
    for (;;) {
        const next = (root + fixedDiv(value, root) + 1) >> 1;
        if (next === root)
            return next;
        root = next;
    }
}
// Standard Encoding code to SID (CFF spec appendix B).
// biome-ignore format: data table
const STANDARD_ENCODING = new Uint8Array([
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32,
    33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64,
    65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 0, 111, 112, 113, 114, 0, 115, 116, 117, 118, 119, 120, 121, 122, 0, 123,
    0, 124, 125, 126, 127, 128, 129, 130, 131, 0, 132, 133, 0, 134, 135, 136, 137, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 138, 0, 139, 0, 0, 0, 0, 140, 141, 142, 143, 0, 0, 0, 0, 0, 144, 0, 0, 0, 145, 0, 0, 146, 147, 148, 149, 0, 0, 0, 0,
]);
