import { brotliCompressSync, constants as zlibConstants } from 'node:zlib';
import { AkemiSubError } from '@akemisub/core';
import { detectFormat, SFNT_TTCF, tag } from '@akemisub/text';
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
const TAG_WOF2 = tag('wOF2');
export function encodeWoff2(sfnt) {
    const format = detectFormat(sfnt);
    if (format !== 'sfnt' && format !== 'ttc') {
        throw new AkemiSubError('font-load-failed', `cannot encode ${format} bytes as woff2`);
    }
    const view = new DataView(sfnt.buffer, sfnt.byteOffset, sfnt.byteLength);
    const isCollection = format === 'ttc';
    let collectionVersion = 0;
    let fonts;
    let totalSfntSize = 0;
    if (isCollection) {
        if (sfnt.length < 12) {
            throw new AkemiSubError('font-load-failed', 'ttc header is truncated');
        }
        collectionVersion = view.getUint32(4);
        const numFonts = view.getUint32(8);
        if (numFonts === 0 || 12 + numFonts * 4 > sfnt.length) {
            throw new AkemiSubError('font-load-failed', `ttc has invalid face count ${numFonts}`);
        }
        fonts = [];
        totalSfntSize = collectionVersion === 0x00020000 ? 24 + numFonts * 4 : 12 + numFonts * 4;
        for (let i = 0; i < numFonts; i++) {
            const entry = readSfntTables(sfnt, view, view.getUint32(12 + i * 4));
            fonts.push(entry);
            totalSfntSize += 12 + entry.tables.length * 16;
        }
    }
    else {
        const entry = readSfntTables(sfnt, view, 0);
        fonts = [entry];
        totalSfntSize = 12 + entry.tables.length * 16;
    }
    const ordered = collectOrderedTables(fonts);
    if (ordered.length === 0 || ordered.length > 0xffff) {
        throw new AkemiSubError('font-load-failed', `invalid table count ${ordered.length}`);
    }
    const dirBytes = [];
    const tableIndices = new Map();
    const rawChunks = [];
    for (let i = 0; i < ordered.length; i++) {
        const table = ordered[i];
        tableIndices.set(table, i);
        const known = KNOWN_TAGS.indexOf(table.tag);
        // version 3 disables the glyf/loca transform in WOFF 2.0 while preserving raw bytes.
        const ver = table.tag === TAG_GLYF || table.tag === TAG_LOCA ? 3 : 0;
        dirBytes.push((ver << 6) | (known >= 0 ? known : 0x3f));
        if (known < 0) {
            dirBytes.push((table.tag >>> 24) & 0xff, (table.tag >>> 16) & 0xff, (table.tag >>> 8) & 0xff, table.tag & 0xff);
        }
        writeBase128(dirBytes, table.length);
        rawChunks.push(table.bytes);
        totalSfntSize += (table.length + 3) & ~3;
    }
    if (isCollection) {
        dirBytes.push((collectionVersion >>> 24) & 0xff, (collectionVersion >>> 16) & 0xff, (collectionVersion >>> 8) & 0xff, collectionVersion & 0xff);
        write255U16(dirBytes, fonts.length);
        for (const font of fonts) {
            write255U16(dirBytes, font.tables.length);
            dirBytes.push((font.flavor >>> 24) & 0xff, (font.flavor >>> 16) & 0xff, (font.flavor >>> 8) & 0xff, font.flavor & 0xff);
            for (const table of font.tables) {
                const idx = tableIndices.get(table);
                if (idx === undefined) {
                    throw new AkemiSubError('internal', 'missing table index while encoding woff2');
                }
                write255U16(dirBytes, idx);
            }
        }
    }
    const uncompressed = Buffer.concat(rawChunks);
    const compressed = brotliCompressSync(uncompressed, {
        params: {
            [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_FONT,
            [zlibConstants.BROTLI_PARAM_QUALITY]: 6,
        },
    });
    const flavor = isCollection ? SFNT_TTCF : fonts[0].flavor;
    const unpadded = 48 + dirBytes.length + compressed.length;
    const totalLength = (unpadded + 3) & ~3;
    const out = new Uint8Array(totalLength);
    const ov = new DataView(out.buffer);
    ov.setUint32(0, TAG_WOF2);
    ov.setUint32(4, flavor);
    ov.setUint32(8, totalLength);
    ov.setUint16(12, ordered.length);
    ov.setUint32(16, totalSfntSize >>> 0);
    ov.setUint32(20, compressed.length);
    ov.setUint16(24, 1);
    out.set(dirBytes, 48);
    out.set(compressed, 48 + dirBytes.length);
    return out;
}
function readSfntTables(sfnt, view, offset) {
    if (offset + 12 > sfnt.length) {
        throw new AkemiSubError('font-load-failed', 'sfnt table directory is truncated');
    }
    const flavor = view.getUint32(offset);
    const numTables = view.getUint16(offset + 4);
    if (numTables === 0 || offset + 12 + numTables * 16 > sfnt.length) {
        throw new AkemiSubError('font-load-failed', 'sfnt table directory is truncated');
    }
    const byTag = new Map();
    for (let i = 0; i < numTables; i++) {
        const rec = offset + 12 + i * 16;
        const t = view.getUint32(rec);
        const tblOff = view.getUint32(rec + 8);
        const tblLen = view.getUint32(rec + 12);
        if (tblOff + tblLen > sfnt.length) {
            throw new AkemiSubError('font-load-failed', 'sfnt table lies outside file');
        }
        byTag.set(t, {
            key: `${t}:${tblOff}:${tblLen}`,
            tag: t,
            offset: tblOff,
            length: tblLen,
            bytes: sfnt.subarray(tblOff, tblOff + tblLen),
        });
    }
    const sorted = [...byTag.keys()].sort((a, b) => a - b);
    return {
        flavor,
        tables: sorted.map((t) => byTag.get(t)),
    };
}
// WOFF 2.0 collections require each face's loca table to immediately follow its paired glyf table.
function collectOrderedTables(fonts) {
    const uniqueByKey = new Map();
    const pairedLoca = new Map();
    const claimedLoca = new Set();
    for (const font of fonts) {
        let glyf;
        let loca;
        for (let i = 0; i < font.tables.length; i++) {
            const t = font.tables[i];
            const canonical = uniqueByKey.get(t.key) ?? t;
            if (!uniqueByKey.has(t.key))
                uniqueByKey.set(t.key, canonical);
            font.tables[i] = canonical;
            if (canonical.tag === TAG_GLYF)
                glyf = canonical;
            else if (canonical.tag === TAG_LOCA)
                loca = canonical;
        }
        if (glyf && loca) {
            const prevLoca = pairedLoca.get(glyf);
            if (prevLoca && prevLoca !== loca) {
                const clone = { ...glyf, key: `${glyf.key}#${pairedLoca.size}` };
                uniqueByKey.set(clone.key, clone);
                const gi = font.tables.indexOf(glyf);
                if (gi >= 0)
                    font.tables[gi] = clone;
                pairedLoca.set(clone, loca);
            }
            else {
                pairedLoca.set(glyf, loca);
            }
            claimedLoca.add(loca);
        }
    }
    const base = [...uniqueByKey.values()]
        .filter((t) => !claimedLoca.has(t))
        .sort((a, b) => a.tag - b.tag || a.offset - b.offset);
    const ordered = [];
    for (const t of base) {
        ordered.push(t);
        const loca = pairedLoca.get(t);
        if (loca)
            ordered.push(loca);
    }
    return ordered;
}
function writeBase128(out, value) {
    const groups = [];
    let v = value >>> 0;
    do {
        groups.push(v & 0x7f);
        v >>>= 7;
    } while (v > 0);
    for (let i = groups.length - 1; i >= 0; i--) {
        out.push(groups[i] | (i > 0 ? 0x80 : 0));
    }
}
function write255U16(out, value) {
    if (value < 253) {
        out.push(value);
    }
    else if (value < 506) {
        out.push(255, value - 253);
    }
    else if (value < 762) {
        out.push(254, value - 506);
    }
    else {
        out.push(253, (value >>> 8) & 0xff, value & 0xff);
    }
}
