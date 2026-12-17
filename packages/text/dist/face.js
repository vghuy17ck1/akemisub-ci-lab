// One face of an sfnt file. Small header tables are read at construction, the rest on first use.
import { Cmap } from './cmap.js';
import { rebuildUnpacked } from './container/woff2-unpacked.js';
import { malformed } from './errors.js';
import { GlyfOutlines } from './glyf.js';
import { UnpackedGlyfOutlines } from './glyf-unpacked.js';
import { Gdef, readLayoutHeader } from './layout.js';
import { readNames } from './name.js';
import { autohintFaceClass, cffOutlinesClass } from './outline-modules.js';
import { tag, tagName } from './tag.js';
const TAG_HEAD = tag('head');
const TAG_BHED = tag('bhed');
const TAG_MAXP = tag('maxp');
const TAG_HHEA = tag('hhea');
const TAG_HMTX = tag('hmtx');
const TAG_VHEA = tag('vhea');
const TAG_VMTX = tag('vmtx');
const TAG_OS2 = tag('OS/2');
const TAG_POST = tag('post');
const TAG_NAME = tag('name');
const TAG_CMAP = tag('cmap');
const TAG_GLYF = tag('glyf');
const TAG_LOCA = tag('loca');
const TAG_CFF = tag('CFF ');
const TAG_CFF2 = tag('CFF2');
const TAG_VORG = tag('VORG');
const TAG_TRUE = tag('true');
const TAG_SBIX = tag('sbix');
const TAG_CBDT = tag('CBDT');
const TAG_EBDT = tag('EBDT');
const TAG_BDAT = tag('bdat');
const TAG_FPGM = tag('fpgm');
const TAG_PREP = tag('prep');
const TAG_EBLC = tag('EBLC');
const TAG_BLOC = tag('bloc');
const TAG_CBLC = tag('CBLC');
const TAG_OTTO = tag('OTTO');
// the tables FreeType clips when they run past the end of the file
const CLIPPED_TAGS = [TAG_HMTX, TAG_VMTX, tag('HMTX'), tag('VMTX')];
export class Face {
    data;
    view;
    /** Index in a TTC, else 0. */
    index;
    sfntVersion;
    head;
    numGlyphs;
    /** maxp runs past the end of the file and was kept, where FreeType drops it. */
    maxpClipped = false;
    /** maxp 1.0 maxSizeOfInstructions, 0 for version 0.5. */
    maxSizeOfInstructions;
    hhea;
    vhea;
    os2;
    post;
    outlineFormat;
    tableTags;
    tableOffsets;
    tableLengths;
    hmtxOffset = -1;
    hmtxLength = 0;
    vmtxOffset = -1;
    vmtxLength = 0;
    cmapCache;
    gsubCache;
    gposCache;
    gdefCache;
    namesCache;
    glyf;
    unpacked;
    cff;
    autohintCache;
    /**
     * `strict` reads the file exactly as FreeType does, see `FontFileOptions`. `unpacked` gives the
     * glyphs of an unpacked WOFF2 font, whose data has no glyf and loca.
     */
    constructor(data, offset, index, strict = false, unpacked) {
        this.data = data;
        this.unpacked = unpacked;
        this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
        this.index = index;
        const view = this.view;
        if (offset + 12 > data.length)
            throw malformed('sfnt', 'table directory is truncated');
        this.sfntVersion = view.getUint32(offset);
        // tt_face_load_font_dir. A short directory is cut to what can be read, except for OTTO,
        // which skips check_table_dir.
        const otto = this.sfntVersion === TAG_OTTO;
        let numTables = view.getUint16(offset + 4);
        const readable = Math.floor((data.length - offset - 12) / 16);
        if (numTables > readable) {
            if (otto)
                throw malformed('sfnt', 'table directory is truncated');
            numTables = readable;
        }
        this.tableTags = new Uint32Array(numTables);
        this.tableOffsets = new Uint32Array(numTables);
        this.tableLengths = new Uint32Array(numTables);
        const seen = new Set();
        let n = 0;
        for (let i = 0; i < numTables; i++) {
            const rec = offset + 12 + i * 16;
            const t = view.getUint32(rec);
            const tableOffset = view.getUint32(rec + 8);
            let length = view.getUint32(rec + 12);
            if (tableOffset > data.length)
                continue;
            if (length > data.length - tableOffset) {
                if (!strict && t === TAG_MAXP && length <= 32 && data.length - tableOffset >= 6) {
                    // Some UVN fonts end a few bytes into maxp. The glyph count is there, so keep the table.
                    length = data.length - tableOffset;
                    this.maxpClipped = true;
                }
                else if (!CLIPPED_TAGS.includes(t)) {
                    continue;
                }
                else {
                    length = (data.length - tableOffset) & ~3;
                }
            }
            if (!otto && (t === TAG_HEAD || t === TAG_BHED) && length < 54) {
                throw malformed('head', 'table is truncated');
            }
            if (seen.has(t))
                continue;
            seen.add(t);
            // an empty table counts as missing, and still hides later ones with its tag
            if (length === 0)
                continue;
            this.tableTags[n] = t;
            this.tableOffsets[n] = tableOffset;
            this.tableLengths[n] = length;
            n++;
        }
        this.tableTags = this.tableTags.subarray(0, n);
        this.head = this.readHead();
        this.outlineFormat = this.readOutlineFormat();
        this.checkMetricsTables();
        this.checkOutlineTables();
        this.numGlyphs = this.readNumGlyphs();
        this.maxSizeOfInstructions = this.readMaxInstructions();
        this.hhea = this.readMetricsHeader(TAG_HHEA);
        this.vhea = this.readMetricsHeader(TAG_VHEA);
        this.os2 = this.readOs2();
        this.post = this.readPost();
        const hmtx = this.findTable(TAG_HMTX);
        if (hmtx >= 0) {
            this.hmtxOffset = this.tableOffsets[hmtx];
            this.hmtxLength = this.tableLengths[hmtx];
        }
        const vmtx = this.findTable(TAG_VMTX);
        if (vmtx >= 0) {
            this.vmtxOffset = this.tableOffsets[vmtx];
            this.vmtxLength = this.tableLengths[vmtx];
        }
    }
    /** The whole font file. `data` is not one for an unpacked WOFF2 font, which is rebuilt here. */
    sfntData() {
        return this.unpacked ? rebuildUnpacked(this.data) : this.data;
    }
    get unitsPerEm() {
        return this.head.unitsPerEm;
    }
    /** Table tags present in this face. */
    tables() {
        return Array.from(this.tableTags, tagName);
    }
    hasTable(name) {
        return this.findTable(tag(name)) >= 0;
    }
    /** The raw table bytes, a view into the font data. */
    table(name) {
        const i = this.findTable(tag(name));
        if (i < 0)
            return undefined;
        const start = this.tableOffsets[i];
        return this.data.subarray(start, start + this.tableLengths[i]);
    }
    /** Offset of a table in `data`, or -1. */
    tableOffset(t) {
        const i = this.findTable(t);
        return i < 0 ? -1 : this.tableOffsets[i];
    }
    tableLength(t) {
        const i = this.findTable(t);
        return i < 0 ? 0 : this.tableLengths[i];
    }
    get cmap() {
        if (!this.cmapCache) {
            const i = this.findTable(TAG_CMAP);
            this.cmapCache =
                i < 0
                    ? Cmap.empty()
                    : new Cmap(this.view, this.tableOffsets[i], this.tableLengths[i], this.numGlyphs);
        }
        return this.cmapCache;
    }
    /** GSUB header offsets, or undefined when the face has no GSUB. */
    get gsub() {
        if (this.gsubCache === undefined)
            this.gsubCache = this.layoutHeader('GSUB');
        return this.gsubCache ?? undefined;
    }
    /** GPOS header offsets, or undefined when the face has no GPOS. */
    get gpos() {
        if (this.gposCache === undefined)
            this.gposCache = this.layoutHeader('GPOS');
        return this.gposCache ?? undefined;
    }
    get gdef() {
        if (this.gdefCache === undefined) {
            const i = this.findTable(tag('GDEF'));
            this.gdefCache =
                i < 0 ? null : new Gdef(this.view, this.tableOffsets[i], this.tableLengths[i]);
        }
        return this.gdefCache ?? undefined;
    }
    layoutHeader(name) {
        const i = this.findTable(tag(name));
        if (i < 0)
            return null;
        return readLayoutHeader(this.view, this.tableOffsets[i], this.tableLengths[i], name);
    }
    /** Glyph for a codepoint through the charmap FreeType selects by default, 0 when missing. */
    glyphIndex(codepoint) {
        return this.cmap.glyphIndex(codepoint);
    }
    /** All name records. Microsoft and Unicode platform strings are decoded from UTF-16BE. */
    names() {
        if (!this.namesCache) {
            const i = this.findTable(TAG_NAME);
            this.namesCache =
                i < 0 ? [] : readNames(this.view, this.tableOffsets[i], this.tableLengths[i]);
        }
        return this.namesCache;
    }
    /** Decoded Microsoft-platform strings for one name ID, in table order. */
    microsoftNames(nameId) {
        const out = [];
        for (const r of this.names()) {
            if (r.platformId === 3 && r.nameId === nameId && r.value !== undefined)
                out.push(r.value);
        }
        return out;
    }
    /** hmtx advance in font units, FreeType's tt_face_get_metrics. */
    advanceWidth(glyph) {
        return this.longMetric(this.hmtxOffset, this.hmtxLength, this.hhea, glyph, 0);
    }
    leftSideBearing(glyph) {
        return this.longMetric(this.hmtxOffset, this.hmtxLength, this.hhea, glyph, 2);
    }
    /** vmtx advance in font units, 0 without vmtx. */
    advanceHeight(glyph) {
        return this.longMetric(this.vmtxOffset, this.vmtxLength, this.vhea, glyph, 0);
    }
    topSideBearing(glyph) {
        return this.longMetric(this.vmtxOffset, this.vmtxLength, this.vhea, glyph, 2);
    }
    get hasHorizontalMetrics() {
        return (this.hhea?.numberOfMetrics ?? 0) > 0 && this.hmtxOffset >= 0;
    }
    get hasVerticalMetrics() {
        return this.vhea !== undefined && this.vmtxOffset >= 0;
    }
    /** VORG vertical origin y for a glyph, or undefined without VORG. */
    verticalOriginY(glyph) {
        const i = this.findTable(TAG_VORG);
        if (i < 0 || this.tableLengths[i] < 8)
            return undefined;
        const base = this.tableOffsets[i];
        const view = this.view;
        const count = view.getUint16(base + 6);
        if (8 + count * 4 > this.tableLengths[i])
            throw malformed('VORG', 'metrics are truncated');
        let lo = 0;
        let hi = count - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const g = view.getUint16(base + 8 + mid * 4);
            if (g === glyph)
                return view.getInt16(base + 10 + mid * 4);
            if (g < glyph)
                lo = mid + 1;
            else
                hi = mid - 1;
        }
        return view.getInt16(base + 4);
    }
    /**
     * True when FT_Load_Glyph with FT_LOAD_DEFAULT hands this face to the autohinter: TrueType
     * outlines, no fpgm and a prep of at most 7 bytes. FreeType 2.14 loosened this rule (commit
     * 202297eb); 2.13 also required maxSizeOfInstructions 0 and no prep.
     */
    get autohinted() {
        return (this.outlineFormat === 'truetype' &&
            this.tableLength(TAG_FPGM) === 0 &&
            this.tableLength(TAG_PREP) <= 7);
    }
    /**
     * Loads a glyph outline scaled with FT_MulFix by `xScale`/`yScale` (16.16, font units to 26.6),
     * as FreeType does without hinting. Pass 0x10000 for font units. Returns false for a bad glyph id.
     */
    loadOutline(glyph, xScale, yScale, out) {
        out.reset();
        if (!(glyph >= 0 && glyph < this.numGlyphs))
            return false;
        if (this.outlineFormat === 'truetype') {
            this.glyfOutlines().load(glyph, xScale, yScale, out);
            return true;
        }
        if (this.outlineFormat === 'cff' || this.outlineFormat === 'cff2') {
            this.cffOutlines().load(glyph, xScale, yScale, out);
            return true;
        }
        return false;
    }
    /** glyf bounding box from the glyph header, all zero for empty glyphs; undefined for CFF. */
    glyphHeaderBounds(glyph, out) {
        if (this.outlineFormat !== 'truetype')
            return false;
        this.glyfOutlines().headerBounds(glyph, out);
        return true;
    }
    glyfOutlines() {
        this.glyf ??= this.unpacked
            ? new UnpackedGlyfOutlines(this, this.unpacked)
            : new GlyfOutlines(this);
        return this.glyf;
    }
    cffOutlines() {
        this.cff ??= new (cffOutlinesClass())(this, this.outlineFormat === 'cff2');
        return this.cff;
    }
    autohinter() {
        this.autohintCache ??= new (autohintFaceClass())(this);
        return this.autohintCache;
    }
    findTable(t) {
        const tags = this.tableTags;
        for (let i = 0; i < tags.length; i++)
            if (tags[i] === t)
                return i;
        return -1;
    }
    readHead() {
        let i = this.findTable(TAG_HEAD);
        if (i < 0)
            i = this.findTable(TAG_BHED);
        if (i < 0)
            throw malformed('head', 'table is missing');
        const o = this.tableOffsets[i];
        // OTTO fonts may declare it short, FreeType reads all 54 bytes anyway
        if (o + 54 > this.data.length)
            throw malformed('head', 'table is truncated');
        const v = this.view;
        const unitsPerEm = v.getUint16(o + 18);
        // sfnt_load_face
        if (unitsPerEm < 16 || unitsPerEm > 16384) {
            throw malformed('head', `unitsPerEm is ${unitsPerEm}`);
        }
        return {
            unitsPerEm,
            flags: v.getUint16(o + 16),
            xMin: v.getInt16(o + 36),
            yMin: v.getInt16(o + 38),
            xMax: v.getInt16(o + 40),
            yMax: v.getInt16(o + 42),
            macStyle: v.getUint16(o + 44),
            indexToLocFormat: v.getInt16(o + 50),
        };
    }
    readOutlineFormat() {
        const loca = this.findTable(TAG_LOCA) >= 0;
        if (loca && this.findTable(TAG_GLYF) >= 0)
            return 'truetype';
        if (this.findTable(TAG_CFF) >= 0)
            return 'cff';
        if (this.findTable(TAG_CFF2) >= 0)
            return 'cff2';
        // without glyf the TrueType driver still opens the face, with every glyph empty
        return loca && !this.hasStrikes() && this.sfntVersion !== TAG_OTTO ? 'truetype' : 'none';
    }
    has(...tags) {
        return tags.some((t) => this.findTable(t) >= 0);
    }
    // tt_face_load_sbit and tt_face_load_strike_metrics: a bitmap size with a usable scale.
    hasStrikes() {
        const i = [TAG_CBLC, TAG_EBLC, TAG_BLOC].map((t) => this.findTable(t)).find((k) => k >= 0);
        if (i === undefined || this.tableLengths[i] < 8)
            return false;
        const color = this.tableTags[i] === TAG_CBLC;
        if (!(color ? this.has(TAG_CBDT) : this.has(TAG_EBDT, TAG_BDAT)))
            return false;
        const o = this.tableOffsets[i];
        const high = this.view.getUint16(o);
        const low = this.view.getUint16(o + 2);
        // some fonts have the version in the wrong byte order
        if (high !== 2 && high !== 3 && low !== 0x200 && low !== 0x300)
            return false;
        let count = this.view.getUint32(o + 4);
        if (count >= 0x10000)
            return false;
        count = Math.min(count, Math.floor((this.tableLengths[i] - 8) / 48));
        for (let k = 0; k < count; k++) {
            if (this.data[o + 8 + 48 * k + 44] && this.data[o + 8 + 48 * k + 45])
                return true;
        }
        return false;
    }
    // sfnt_load_face: only Apple bitmap fonts and old Mac fonts may leave the metrics out.
    checkMetricsTables() {
        const outlines = this.has(TAG_GLYF, TAG_CFF, TAG_CFF2);
        const appleBitmaps = !outlines && this.has(TAG_BHED) && !this.has(TAG_SBIX);
        if (appleBitmaps)
            return;
        if (this.has(TAG_HHEA)) {
            if (!this.has(TAG_HMTX))
                throw malformed('hmtx', 'table is missing');
        }
        else if (this.sfntVersion !== TAG_TRUE) {
            throw malformed('hhea', 'table is missing');
        }
    }
    // cff_face_init wants CFF data in an OTTO font. tt_face_init wants loca in a font with outlines,
    // or with no bitmaps.
    checkOutlineTables() {
        if (this.has(TAG_CFF, TAG_CFF2))
            return;
        if (this.sfntVersion === TAG_OTTO)
            throw malformed('CFF ', 'table is missing');
        if (this.has(TAG_LOCA))
            return;
        const outlines = this.has(TAG_GLYF) && !this.has(TAG_CBLC, TAG_CBDT);
        if (outlines || !this.hasStrikes() || this.has(TAG_SBIX))
            throw malformed('loca', 'table is missing');
    }
    // FreeType ignores a failed maxp load: no glyphs, or the CharStrings count for CFF.
    readNumGlyphs() {
        const i = this.findTable(TAG_MAXP);
        // a table declared shorter than 6 bytes is read past its end
        if (i >= 0 && this.tableOffsets[i] + 6 <= this.data.length) {
            return this.view.getUint16(this.tableOffsets[i] + 4);
        }
        const cff = this.outlineFormat === 'cff' || this.outlineFormat === 'cff2';
        return cff ? this.cffOutlines().glyphCount : 0;
    }
    readMaxInstructions() {
        const i = this.findTable(TAG_MAXP);
        if (i < 0 || this.tableLengths[i] < 32)
            return 0;
        const o = this.tableOffsets[i];
        return this.view.getUint32(o) < 0x10000 ? 0 : this.view.getUint16(o + 26);
    }
    readMetricsHeader(t) {
        const i = this.findTable(t);
        if (i < 0)
            return undefined;
        if (this.tableLengths[i] < 36)
            throw malformed(tagName(t), 'table is truncated');
        const o = this.tableOffsets[i];
        const v = this.view;
        return {
            ascender: v.getInt16(o + 4),
            descender: v.getInt16(o + 6),
            lineGap: v.getInt16(o + 8),
            advanceMax: v.getUint16(o + 10),
            caretSlopeRise: v.getInt16(o + 18),
            caretSlopeRun: v.getInt16(o + 20),
            caretOffset: v.getInt16(o + 22),
            numberOfMetrics: v.getUint16(o + 34),
        };
    }
    // tt_face_load_os2: a table too short for its version counts as missing.
    readOs2() {
        const i = this.findTable(TAG_OS2);
        if (i < 0)
            return undefined;
        const o = this.tableOffsets[i];
        const length = this.tableLengths[i];
        if (length < 78)
            return undefined;
        const v = this.view;
        const version = v.getUint16(o);
        const need = version >= 5 ? 100 : version >= 2 ? 96 : version >= 1 ? 86 : 78;
        if (length < need)
            return undefined;
        const u16 = (at) => v.getUint16(o + at);
        const i16 = (at) => v.getInt16(o + at);
        const u32 = (at) => v.getUint32(o + at);
        return {
            version,
            xAvgCharWidth: i16(2),
            usWeightClass: u16(4),
            usWidthClass: u16(6),
            fsType: u16(8),
            ySubscriptXSize: i16(10),
            ySubscriptYSize: i16(12),
            ySubscriptXOffset: i16(14),
            ySubscriptYOffset: i16(16),
            ySuperscriptXSize: i16(18),
            ySuperscriptYSize: i16(20),
            ySuperscriptXOffset: i16(22),
            ySuperscriptYOffset: i16(24),
            yStrikeoutSize: i16(26),
            yStrikeoutPosition: i16(28),
            sFamilyClass: i16(30),
            panose: this.data.slice(o + 32, o + 42),
            ulUnicodeRange: [u32(42), u32(46), u32(50), u32(54)],
            achVendID: String.fromCharCode(this.data[o + 58], this.data[o + 59], this.data[o + 60], this.data[o + 61]),
            fsSelection: u16(62),
            usFirstCharIndex: u16(64),
            usLastCharIndex: u16(66),
            sTypoAscender: i16(68),
            sTypoDescender: i16(70),
            sTypoLineGap: i16(72),
            usWinAscent: u16(74),
            usWinDescent: u16(76),
            ulCodePageRange: version >= 1 ? [u32(78), u32(82)] : [0, 0],
            sxHeight: version >= 2 ? i16(86) : 0,
            sCapHeight: version >= 2 ? i16(88) : 0,
            usDefaultChar: version >= 2 ? u16(90) : 0,
            usBreakChar: version >= 2 ? u16(92) : 0,
            usMaxContext: version >= 2 ? u16(94) : 0,
            usLowerOpticalPointSize: version >= 5 ? u16(96) : 0,
            usUpperOpticalPointSize: version >= 5 ? u16(98) : 0xffff,
        };
    }
    readPost() {
        const i = this.findTable(TAG_POST);
        if (i < 0 || this.tableLengths[i] < 32)
            return undefined;
        const o = this.tableOffsets[i];
        const v = this.view;
        return {
            version: v.getUint32(o),
            italicAngle: v.getInt32(o + 4),
            underlinePosition: v.getInt16(o + 8),
            underlineThickness: v.getInt16(o + 10),
            isFixedPitch: v.getUint32(o + 12),
        };
    }
    longMetric(offset, length, header, glyph, field) {
        if (offset < 0 || !header)
            return 0;
        const v = this.view;
        const longs = header.numberOfMetrics;
        if (glyph < longs) {
            const at = glyph * 4 + field;
            if (at + 2 > length)
                return 0;
            return field === 0 ? v.getUint16(offset + at) : v.getInt16(offset + at);
        }
        if (field === 0) {
            // Glyphs past the long metrics reuse the last advance.
            if (longs === 0)
                return 0;
            const at = (longs - 1) * 4;
            return at + 2 > length ? 0 : v.getUint16(offset + at);
        }
        const at = longs * 4 + (glyph - longs) * 2;
        return at + 2 > length ? 0 : v.getInt16(offset + at);
    }
}
