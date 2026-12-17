// WOFF 1.0 to sfnt, following the W3C WOFF spec and FreeType's sfwoff.c checks.
import { malformed } from '../errors.js';
import { ByteWriter, setDirectoryEntry, writeOffsetTable } from './sfnt-writer.js';
const HEADER_SIZE = 44;
const ENTRY_SIZE = 20;
export async function decodeWoff(data, inflate) {
    if (data.length < HEADER_SIZE)
        throw malformed('woff', 'header is truncated');
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const flavor = view.getUint32(4);
    const length = view.getUint32(8);
    const numTables = view.getUint16(12);
    if (length !== data.length)
        throw malformed('woff', `length ${length} does not match the file size ${data.length}`);
    if (numTables === 0 || HEADER_SIZE + numTables * ENTRY_SIZE > length) {
        throw malformed('woff', `bad table count ${numTables}`);
    }
    const tags = [];
    const entries = [];
    let total = 12 + numTables * 16;
    for (let i = 0; i < numTables; i++) {
        const e = HEADER_SIZE + i * ENTRY_SIZE;
        const tag = view.getUint32(e);
        const offset = view.getUint32(e + 4);
        const compLength = view.getUint32(e + 8);
        const origLength = view.getUint32(e + 12);
        if (i > 0 && tag <= tags[i - 1])
            throw malformed('woff', 'table directory is not sorted');
        if (offset + compLength > length ||
            compLength > origLength ||
            offset < HEADER_SIZE + numTables * ENTRY_SIZE) {
            throw malformed('woff', `bad table entry ${i}`);
        }
        tags.push(tag);
        entries.push({ offset, compLength, origLength });
        total += (origLength + 3) & ~3;
    }
    const out = new ByteWriter(total);
    const directory = writeOffsetTable(out, flavor, tags);
    const jobs = [];
    for (let i = 0; i < numTables; i++) {
        const { offset, compLength, origLength } = entries[i];
        const start = out.length;
        out.reserve(origLength);
        out.length += origLength;
        out.pad4();
        setDirectoryEntry(out, directory, i, start, origLength);
        const src = data.subarray(offset, offset + compLength);
        const dst = out.bytes.subarray(start, start + origLength);
        if (compLength === origLength)
            dst.set(src);
        else
            jobs.push(inflate(src, dst));
    }
    await Promise.all(jobs);
    return out.result();
}
