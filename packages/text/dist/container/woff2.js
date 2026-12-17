// WOFF 2.0 to sfnt or TTC. Ported from google/woff2 src/woff2_dec.cc (MIT, Copyright Google Inc.)
// at commit 7b67e12, which adds the overlapSimpleBitmap that release v1.0.2 lacks.
import { malformed } from '../errors.js';
import { tag } from '../tag.js';
import { ByteWriter, setDirectoryEntry, writeOffsetTable } from './sfnt-writer.js';
import { Woff2Glyf } from './woff2-glyf.js';
import { Reader } from './woff2-reader.js';
const KNOWN_TAGS = [
    'cmap',
    'head',
    'hhea',
    'hmtx',
    'maxp',
    'name',
    'OS/2',
    'post',
    'cvt ',
    'fpgm',
    'glyf',
    'loca',
    'prep',
    'CFF ',
    'VORG',
    'EBDT',
    'EBLC',
    'gasp',
    'hdmx',
    'kern',
    'LTSH',
    'PCLT',
    'VDMX',
    'vhea',
    'vmtx',
    'BASE',
    'GDEF',
    'GPOS',
    'GSUB',
    'EBSC',
    'JSTF',
    'MATH',
    'CBDT',
    'CBLC',
    'COLR',
    'CPAL',
    'SVG ',
    'sbix',
    'acnt',
    'avar',
    'bdat',
    'bloc',
    'bsln',
    'cvar',
    'fdsc',
    'feat',
    'fmtx',
    'fvar',
    'gvar',
    'hsty',
    'just',
    'lcar',
    'mort',
    'morx',
    'opbd',
    'prop',
    'trak',
    'Zapf',
    'Silf',
    'Glat',
    'Gloc',
    'Feat',
    'Sill',
].map(tag);
const TAG_GLYF = tag('glyf');
const TAG_LOCA = tag('loca');
const TAG_HHEA = tag('hhea');
const TAG_HMTX = tag('hmtx');
const TAG_HEAD = tag('head');
const TTC_FLAVOR = tag('ttcf');
const HEADER_SIZE = 48;
const MAX_COMPRESSION_RATIO = 100;
/** Reads and validates the WOFF2 header and directories (ReadWOFF2Header). */
export function readWoff2Header(data) {
    const r = new Reader(data, 'woff2');
    if (r.u32() !== tag('wOF2'))
        throw malformed('woff2', 'bad signature');
    const flavor = r.u32();
    const length = r.u32();
    if (length !== data.length)
        throw malformed('woff2', `length ${length} does not match the file size ${data.length}`);
    const numTables = r.u16();
    if (numTables === 0)
        throw malformed('woff2', 'no tables');
    r.skip(6);
    const compressedLength = r.u32();
    r.skip(4);
    const metaOffset = r.u32();
    const metaLength = r.u32();
    r.skip(4);
    const privOffset = r.u32();
    const privLength = r.u32();
    if (metaOffset !== 0 && (metaOffset >= length || length - metaOffset < metaLength)) {
        throw malformed('woff2', 'bad metadata block');
    }
    if (privOffset !== 0 && (privOffset >= length || length - privOffset < privLength)) {
        throw malformed('woff2', 'bad private block');
    }
    const tables = [];
    let srcOffset = 0;
    for (let i = 0; i < numTables; i++) {
        const flagByte = r.u8();
        const t = (flagByte & 0x3f) === 0x3f ? r.u32() : KNOWN_TAGS[flagByte & 0x3f];
        const version = (flagByte >> 6) & 3;
        // glyf and loca use version 0 for their transform; other tables use version 0 for none.
        const transformed = t === TAG_GLYF || t === TAG_LOCA ? version === 0 : version !== 0;
        const origLength = r.base128();
        let srcLength = origLength;
        if (transformed) {
            srcLength = r.base128();
            if (t === TAG_LOCA && srcLength !== 0)
                throw malformed('woff2', 'transformed loca has data');
        }
        tables.push({ tag: t, transformed, srcOffset, srcLength, origLength });
        srcOffset += srcLength;
        if (srcOffset > 0xffffffff)
            throw malformed('woff2', 'tables are too large');
    }
    const uncompressedSize = srcOffset;
    let collectionVersion = 0;
    const fonts = [];
    if (flavor === TTC_FLAVOR) {
        collectionVersion = r.u32();
        if (collectionVersion !== 0x00010000 && collectionVersion !== 0x00020000) {
            throw malformed('woff2', 'bad collection version');
        }
        const numFonts = r.u255();
        if (numFonts === 0)
            throw malformed('woff2', 'collection has no fonts');
        for (let i = 0; i < numFonts; i++) {
            const count = r.u255();
            if (count === 0)
                throw malformed('woff2', `font ${i} has no tables`);
            const fontFlavor = r.u32();
            const indices = [];
            let glyf = 0;
            let loca = 0;
            for (let j = 0; j < count; j++) {
                const index = r.u255();
                if (index >= tables.length)
                    throw malformed('woff2', 'bad table index');
                indices.push(index);
                if (tables[index].tag === TAG_LOCA)
                    loca = index;
                if (tables[index].tag === TAG_GLYF)
                    glyf = index;
            }
            if ((glyf > 0 || loca > 0) && (glyf > loca || loca - glyf !== 1)) {
                throw malformed('woff2', 'loca must follow glyf');
            }
            fonts.push({ flavor: fontFlavor, tables: indices });
        }
    }
    else {
        fonts.push({ flavor, tables: tables.map((_, i) => i) });
    }
    const compressedOffset = r.pos;
    let end = round4(compressedOffset + compressedLength);
    if (end > length)
        throw malformed('woff2', 'compressed data is truncated');
    if (metaOffset !== 0) {
        if (end !== metaOffset)
            throw malformed('woff2', 'metadata block is misplaced');
        end = round4(metaOffset + metaLength);
    }
    if (privOffset !== 0) {
        if (end !== privOffset)
            throw malformed('woff2', 'private block is misplaced');
        end = round4(privOffset + privLength);
    }
    if (end !== round4(length))
        throw malformed('woff2', 'unexpected data after the last block');
    if (uncompressedSize < 1 || uncompressedSize / length > MAX_COMPRESSION_RATIO) {
        throw malformed('woff2', `implausible decompressed size ${uncompressedSize}`);
    }
    return {
        flavor,
        tables,
        fonts,
        collectionVersion,
        compressedOffset,
        compressedLength,
        uncompressedSize,
    };
}
/** Rebuilds the sfnt or TTC from the decompressed table stream (ConvertWOFF2ToTTF). */
export function reconstructWoff2(header, stream, kernel) {
    const { tables, fonts } = header;
    const out = new ByteWriter(header.uncompressedSize * 2 + 1024);
    const isCollection = header.collectionVersion !== 0;
    const directories = [];
    const sortedTables = [];
    let ttcOffsets = 0;
    if (isCollection) {
        out.u32(TTC_FLAVOR);
        out.u32(header.collectionVersion);
        out.u32(fonts.length);
        ttcOffsets = out.length;
        for (let i = 0; i < fonts.length; i++)
            out.u32(0);
        if (header.collectionVersion === 0x00020000) {
            out.u32(0);
            out.u32(0);
            out.u32(0);
        }
    }
    for (let i = 0; i < fonts.length; i++) {
        const font = fonts[i];
        // Directory entries are sorted by tag; a later duplicate tag replaces an earlier one, as in woff2.
        const byTag = new Map();
        for (const index of font.tables)
            byTag.set(tables[index].tag, index);
        const sorted = [...byTag.keys()].sort((a, b) => a - b).map((t) => byTag.get(t));
        if (isCollection)
            out.setU32(ttcOffsets + i * 4, out.length);
        directories.push(writeOffsetTable(out, isCollection ? font.flavor : header.flavor, sorted.map((j) => tables[j].tag)));
        sortedTables.push(sorted);
    }
    const done = new Map();
    const glyfDone = new Map();
    for (let f = 0; f < fonts.length; f++) {
        const indices = sortedTables[f];
        const glyfIndex = indices.find((j) => tables[j].tag === TAG_GLYF);
        const locaIndex = indices.find((j) => tables[j].tag === TAG_LOCA);
        if ((glyfIndex === undefined) !== (locaIndex === undefined))
            throw malformed('woff2', 'glyf and loca must come together');
        let glyf;
        if (glyfIndex !== undefined && locaIndex !== undefined) {
            const g = tables[glyfIndex];
            const l = tables[locaIndex];
            if (g.transformed !== l.transformed)
                throw malformed('woff2', 'glyf and loca transforms differ');
            if (g.transformed) {
                glyf = glyfDone.get(glyfIndex);
                if (!glyf) {
                    glyf = reconstructGlyf(source(stream, g), l.origLength, out, kernel, g.origLength);
                    glyfDone.set(glyfIndex, glyf);
                    done.set(glyfIndex, glyf.glyf);
                    done.set(locaIndex, glyf.loca);
                }
            }
        }
        const hheaIndex = indices.find((j) => tables[j].tag === TAG_HHEA);
        for (const j of indices) {
            if (done.has(j))
                continue;
            const table = tables[j];
            const src = source(stream, table);
            const offset = out.length;
            if (!table.transformed) {
                out.write(src);
                // woff2 zeroes checkSumAdjustment, since it no longer matches.
                if (table.tag === TAG_HEAD) {
                    if (src.length < 12)
                        throw malformed('head', 'table is truncated');
                    out.setU32(offset + 8, 0);
                }
            }
            else if (table.tag === TAG_HMTX) {
                if (!glyf)
                    throw malformed('hmtx', 'transform needs a transformed glyf table');
                if (hheaIndex === undefined)
                    throw malformed('hmtx', 'transform needs hhea');
                const hhea = source(stream, tables[hheaIndex]);
                if (hhea.length < 36)
                    throw malformed('hhea', 'table is truncated');
                const numHMetrics = (hhea[34] << 8) | hhea[35];
                reconstructHmtx(src, glyf.numGlyphs, numHMetrics, glyf.xMins, out);
            }
            else {
                throw malformed('woff2', `unknown transform for table ${table.tag.toString(16)}`);
            }
            done.set(j, { offset, length: out.length - offset });
            out.pad4();
        }
        for (let i = 0; i < indices.length; i++) {
            const entry = done.get(indices[i]);
            setDirectoryEntry(out, directories[f], i, entry.offset, entry.length);
        }
    }
    return out.result();
}
function source(stream, table) {
    if (table.srcOffset + table.srcLength > stream.length)
        throw malformed('woff2', 'table data is truncated');
    return stream.subarray(table.srcOffset, table.srcOffset + table.srcLength);
}
function round4(n) {
    return Math.ceil(n / 4) * 4;
}
/** ReconstructGlyf: rebuilds glyf and loca from the seven substreams. */
function reconstructGlyf(data, locaLength, out, kernel, glyfHint) {
    const parts = kernel?.glyf(data, locaLength, glyfHint);
    if (parts)
        return writeGlyfParts(parts, out);
    const glyf = new Woff2Glyf(data);
    const { numGlyphs, indexFormat } = glyf;
    if (locaLength !== (indexFormat ? 4 : 2) * (numGlyphs + 1))
        throw malformed('loca', 'length does not match numGlyphs');
    const glyfStart = out.length;
    const locaValues = new Uint32Array(numGlyphs + 1);
    const xMins = new Int16Array(numGlyphs);
    for (let i = 0; i < numGlyphs; i++) {
        locaValues[i] = out.length - glyfStart;
        const bytes = glyf.buildNext(i);
        out.write(bytes);
        out.pad4();
        if (bytes.length > 0)
            xMins[i] = ((bytes[2] << 24) >> 16) | bytes[3];
    }
    const glyfLength = out.length - glyfStart;
    locaValues[numGlyphs] = glyfLength;
    const locaStart = out.length;
    for (let i = 0; i <= numGlyphs; i++) {
        if (indexFormat)
            out.u32(locaValues[i]);
        else
            out.u16(locaValues[i] >>> 1);
    }
    const locaEnd = out.length;
    out.pad4();
    return {
        glyf: { offset: glyfStart, length: glyfLength },
        loca: { offset: locaStart, length: locaEnd - locaStart },
        numGlyphs,
        xMins,
    };
}
/** The glyf and loca tables the kernel rebuilt, written as `reconstructGlyf` writes them. */
function writeGlyfParts(parts, out) {
    const glyfStart = out.length;
    out.write(parts.glyf);
    const locaStart = out.length;
    for (let i = 0; i <= parts.numGlyphs; i++) {
        if (parts.indexFormat)
            out.u32(parts.offsets[i]);
        else
            out.u16(parts.offsets[i] >>> 1);
    }
    const locaEnd = out.length;
    out.pad4();
    return {
        glyf: { offset: glyfStart, length: parts.glyf.length },
        loca: { offset: locaStart, length: locaEnd - locaStart },
        numGlyphs: parts.numGlyphs,
        xMins: parts.xMins,
    };
}
/** ReconstructTransformedHmtx. */
function reconstructHmtx(data, numGlyphs, numHMetrics, xMins, out) {
    const r = new Reader(data, 'hmtx');
    const flags = r.u8();
    const proportionalLsbs = (flags & 1) === 0;
    const monospaceLsbs = (flags & 2) === 0;
    if ((flags & 0xfc) !== 0)
        throw malformed('hmtx', 'reserved transform flags are set');
    if (proportionalLsbs && monospaceLsbs)
        throw malformed('hmtx', 'transform keeps both lsb arrays');
    if (numHMetrics < 1 || numHMetrics > numGlyphs)
        throw malformed('hmtx', `bad numberOfHMetrics ${numHMetrics}`);
    const advances = new Uint16Array(numHMetrics);
    for (let i = 0; i < numHMetrics; i++)
        advances[i] = r.u16();
    const lsbs = new Int16Array(numGlyphs);
    for (let i = 0; i < numGlyphs; i++) {
        const explicit = i < numHMetrics ? proportionalLsbs : monospaceLsbs;
        lsbs[i] = explicit ? r.u16() : xMins[i];
    }
    for (let i = 0; i < numGlyphs; i++) {
        if (i < numHMetrics)
            out.u16(advances[i]);
        out.u16(lsbs[i] & 0xffff);
    }
}
