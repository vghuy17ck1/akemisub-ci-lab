// sfnt table directory and TTC collections. Checksums are ignored, as FreeType does.
import { UNPACKED_DIRECTORY, UNPACKED_SIGNATURE, unpackedGlyf, } from './container/woff2-unpacked.js';
import { FontError, malformed } from './errors.js';
import { Face } from './face.js';
import { tag } from './tag.js';
export const SFNT_TRUETYPE = 0x00010000;
export const SFNT_OTTO = tag('OTTO');
export const SFNT_TRUE = tag('true');
export const SFNT_TTCF = tag('ttcf');
export const SFNT_WOFF = tag('wOFF');
export const SFNT_WOFF2 = tag('wOF2');
export function detectFormat(data) {
    if (data.length < 4)
        return 'unknown';
    const sig = ((data[0] << 24) | (data[1] << 16) | (data[2] << 8) | data[3]) >>> 0;
    if (sig === SFNT_TRUETYPE || sig === SFNT_OTTO || sig === SFNT_TRUE)
        return 'sfnt';
    if (sig === SFNT_TTCF)
        return 'ttc';
    if (sig === SFNT_WOFF)
        return 'woff';
    if (sig === SFNT_WOFF2)
        return 'woff2';
    if (sig === UNPACKED_SIGNATURE)
        return 'unpacked';
    return 'unknown';
}
/** A decoded sfnt file or TTC collection. Faces are parsed on first access. */
export class FontFile {
    data;
    faceCount;
    offsets;
    faces;
    strict;
    unpacked;
    constructor(data, options = {}) {
        this.data = data;
        this.strict = options.strict ?? false;
        const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
        const format = detectFormat(data);
        if (format === 'ttc') {
            if (data.length < 12)
                throw malformed('ttcf', 'header is truncated');
            const count = view.getUint32(8);
            if (count === 0 || 12 + count * 4 > data.length) {
                throw malformed('ttcf', `bad face count ${count}`);
            }
            this.offsets = new Uint32Array(count);
            for (let i = 0; i < count; i++)
                this.offsets[i] = view.getUint32(12 + i * 4);
        }
        else if (format === 'sfnt') {
            this.offsets = new Uint32Array(1);
        }
        else if (format === 'unpacked') {
            this.offsets = Uint32Array.of(UNPACKED_DIRECTORY);
            this.unpacked = unpackedGlyf(data);
        }
        else if (format === 'woff' || format === 'woff2') {
            throw new FontError('font-unsupported', format, 'decode it with loadFontFile');
        }
        else {
            throw new FontError('font-unsupported', 'sfnt', 'not a TrueType, OpenType or WOFF font');
        }
        this.faceCount = this.offsets.length;
        this.faces = new Array(this.faceCount);
    }
    face(index = 0) {
        if (!(index >= 0 && index < this.faceCount)) {
            throw new FontError('font-unsupported', 'ttcf', `face ${index} of ${this.faceCount}`);
        }
        let face = this.faces[index];
        if (!face) {
            face = new Face(this.data, this.offsets[index], index, this.strict, this.unpacked);
            this.faces[index] = face;
        }
        return face;
    }
}
/** Parses an uncompressed sfnt or TTC. Use loadFontFile for WOFF and WOFF2. */
export function parseFontFile(data, options) {
    return new FontFile(data, options);
}
