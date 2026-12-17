// A WOFF2 font unpacked without rebuilding its glyphs, in one buffer: a signature, an sfnt table
// directory over the decompressed tables, those tables, and where each glyph starts in the
// transformed glyf table. A face reads the tables in place and rebuilds a glyph when it is used.
import { malformed } from '../errors.js';
import { tag } from '../tag.js';
import { ByteWriter, setDirectoryEntry, writeOffsetTable } from './sfnt-writer.js';
import { reconstructWoff2 } from './woff2.js';
import { INDEX_STRIDE, Woff2Glyf } from './woff2-glyf.js';
export const UNPACKED_SIGNATURE = tag('akW2');
/** Where the sfnt directory starts: after the signature and the offset of the glyph index. */
export const UNPACKED_DIRECTORY = 8;
const TAG_GLYF = tag('glyf');
const TAG_LOCA = tag('loca');
/**
 * True for one font whose only transform is that of glyf and loca. A transformed hmtx needs the
 * xMin of every glyph, so such a font is rebuilt whole, as is a collection.
 */
export function canUnpack(header) {
    if (header.collectionVersion !== 0)
        return false;
    const byTag = tablesByTag(header);
    const glyf = byTag.get(TAG_GLYF);
    const loca = byTag.get(TAG_LOCA);
    if (!glyf?.transformed || !loca?.transformed)
        return false;
    if (glyf.srcLength === 0 || loca.origLength === 0)
        return false;
    return [...byTag.values()].every((t) => !t.transformed || t === glyf || t === loca);
}
/** The buffer for a font `canUnpack` accepts. Decompress into `stream`, then call `seal`. */
export function allocateUnpacked(header) {
    const start = streamStart(tablesByTag(header).size);
    // loca holds one offset of 2 or 4 bytes per glyph and one more, which bounds the glyph count
    const glyphs = Math.min(tablesByTag(header).get(TAG_LOCA).origLength >> 1, 0xffff);
    const indexOffset = (start + header.uncompressedSize + 3) & ~3;
    const data = new Uint8Array(indexOffset + glyphs * INDEX_STRIDE * 4);
    return { data, stream: data.subarray(start, start + header.uncompressedSize) };
}
/** Writes the directory and the glyph index. Throws for a glyf table that cannot be rebuilt. */
export function sealUnpacked(header, data) {
    const byTag = tablesByTag(header);
    const tags = [...byTag.keys()].sort((a, b) => a - b);
    const start = streamStart(tags.length);
    const glyfTable = byTag.get(TAG_GLYF);
    const glyfOffset = start + glyfTable.srcOffset;
    const glyf = new Woff2Glyf(data.subarray(glyfOffset, glyfOffset + glyfTable.srcLength));
    const locaLength = byTag.get(TAG_LOCA).origLength;
    if (locaLength !== (glyf.indexFormat ? 4 : 2) * (glyf.numGlyphs + 1))
        throw malformed('loca', 'length does not match numGlyphs');
    const indexOffset = (start + header.uncompressedSize + 3) & ~3;
    glyf.index(new Uint32Array(data.buffer, indexOffset, glyf.numGlyphs * INDEX_STRIDE));
    const out = new ByteWriter(start);
    out.u32(UNPACKED_SIGNATURE);
    out.u32(indexOffset);
    const directory = writeOffsetTable(out, header.flavor, tags);
    tags.forEach((t, i) => {
        const table = byTag.get(t);
        // glyf and loca are not there: both entries cover the transformed glyf, loca with its length
        if (t === TAG_LOCA)
            setDirectoryEntry(out, directory, i, glyfOffset, locaLength);
        else
            setDirectoryEntry(out, directory, i, start + table.srcOffset, table.srcLength);
    });
    data.set(out.result());
    return data;
}
/** The glyphs of an unpacked buffer. */
export function unpackedGlyf(data) {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const indexOffset = view.getUint32(4);
    const entry = directoryEntries(view).find((e) => e.tag === TAG_GLYF);
    if (!entry)
        throw malformed('glyf', 'table is missing');
    const glyf = new Woff2Glyf(data.subarray(entry.offset, entry.offset + entry.length));
    const length = glyf.numGlyphs * INDEX_STRIDE;
    const at = data.byteOffset + indexOffset;
    if ((at & 3) !== 0 || indexOffset + length * 4 > data.length)
        throw malformed('glyf', 'bad glyph index');
    return { glyf, index: new Uint32Array(data.buffer, at, length) };
}
/** The sfnt of an unpacked buffer, for code that needs a real font file. */
export function rebuildUnpacked(data) {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const entries = directoryEntries(view);
    const start = streamStart(entries.length);
    const stream = data.subarray(start, view.getUint32(4));
    const tables = entries.map((e) => ({
        tag: e.tag,
        transformed: e.tag === TAG_GLYF || e.tag === TAG_LOCA,
        srcOffset: e.offset - start,
        srcLength: e.tag === TAG_LOCA ? 0 : e.length,
        origLength: e.length,
    }));
    const flavor = view.getUint32(UNPACKED_DIRECTORY);
    return reconstructWoff2({
        flavor,
        tables,
        fonts: [{ flavor, tables: tables.map((_, i) => i) }],
        collectionVersion: 0,
        compressedOffset: 0,
        compressedLength: 0,
        uncompressedSize: stream.length,
    }, stream);
}
// A later table with the same tag replaces an earlier one, as in `reconstructWoff2`
function tablesByTag(header) {
    return new Map(header.tables.map((t) => [t.tag, t]));
}
function streamStart(numTables) {
    return UNPACKED_DIRECTORY + 12 + numTables * 16;
}
function directoryEntries(view) {
    const count = view.getUint16(UNPACKED_DIRECTORY + 4);
    return Array.from({ length: count }, (_, i) => {
        const at = UNPACKED_DIRECTORY + 12 + i * 16;
        return {
            tag: view.getUint32(at),
            offset: view.getUint32(at + 8),
            length: view.getUint32(at + 12),
        };
    });
}
