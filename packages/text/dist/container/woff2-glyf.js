// The transformed glyf table of WOFF 2.0 and the rebuild of its glyphs, one at a time. Ported from
// google/woff2 src/woff2_dec.cc (MIT, Copyright Google Inc.).
import { malformed } from '../errors.js';
import { ByteWriter } from './sfnt-writer.js';
import { Reader } from './woff2-reader.js';
const GLYF_ON_CURVE = 1 << 0;
const GLYF_X_SHORT = 1 << 1;
const GLYF_Y_SHORT = 1 << 2;
const GLYF_REPEAT = 1 << 3;
const GLYF_THIS_X_IS_SAME = 1 << 4;
const GLYF_THIS_Y_IS_SAME = 1 << 5;
const GLYF_OVERLAP_SIMPLE = 1 << 6;
const ARG_1_AND_2_ARE_WORDS = 1 << 0;
const WE_HAVE_A_SCALE = 1 << 3;
const MORE_COMPONENTS = 1 << 5;
const WE_HAVE_AN_X_AND_Y_SCALE = 1 << 6;
const WE_HAVE_A_TWO_BY_TWO = 1 << 7;
const WE_HAVE_INSTRUCTIONS = 1 << 8;
/** Positions kept per glyph by `Woff2Glyf.index`, one for each substream read in turn. */
export const INDEX_STRIDE = 6;
export class Woff2Glyf {
    numGlyphs;
    /** 0 for short loca offsets, 1 for long ones. */
    indexFormat;
    nContourStream;
    nPointsStream;
    flagStream;
    glyphStream;
    compositeStream;
    bboxStream;
    instructionStream;
    overlapBitmap;
    bboxBitmap;
    contourPoints = [];
    points = new PointBytes();
    glyph = new ByteWriter(5120);
    /** `data` is the transformed table. */
    constructor(data) {
        const file = new Reader(data, 'glyf');
        file.u16();
        const optionFlags = file.u16();
        this.numGlyphs = file.u16();
        this.indexFormat = file.u16();
        let offset = 36;
        if (offset > data.length)
            throw malformed('glyf', 'transform header is truncated');
        const next = () => {
            const size = file.u32();
            if (size > data.length - offset)
                throw malformed('glyf', 'substream is truncated');
            const stream = new Reader(data.subarray(offset, offset + size), 'glyf');
            offset += size;
            return stream;
        };
        this.nContourStream = next();
        this.nPointsStream = next();
        this.flagStream = next();
        this.glyphStream = next();
        this.compositeStream = next();
        this.bboxStream = next();
        this.instructionStream = next();
        if (optionFlags & 1) {
            const length = (this.numGlyphs + 7) >> 3;
            if (length > data.length - offset)
                throw malformed('glyf', 'overlap bitmap is truncated');
            this.overlapBitmap = data.subarray(offset, offset + length);
        }
        this.bboxBitmap = this.bboxStream.bytes(((this.numGlyphs + 31) >> 5) << 2);
    }
    /**
     * Walks every glyph without decoding its points and records where it starts in the substreams,
     * so that `buildAt` can rebuild any of them. Throws for a table `buildNext` cannot rebuild.
     */
    index(out) {
        const { nContourStream, nPointsStream, flagStream, glyphStream, compositeStream } = this;
        const { bboxStream, instructionStream } = this;
        for (let i = 0; i < this.numGlyphs; i++) {
            const k = i * INDEX_STRIDE;
            out[k] = nPointsStream.pos;
            out[k + 1] = flagStream.pos;
            out[k + 2] = glyphStream.pos;
            out[k + 3] = compositeStream.pos;
            out[k + 4] = bboxStream.pos;
            out[k + 5] = instructionStream.pos;
            const haveBbox = this.haveBbox(i);
            const nContours = nContourStream.u16();
            if (nContours === 0xffff) {
                if (!haveBbox)
                    throw malformed('glyf', `composite glyph ${i} has no bbox`);
                const haveInstructions = this.skipComposite();
                bboxStream.skip(8);
                if (haveInstructions)
                    instructionStream.skip(glyphStream.u255());
            }
            else if (nContours > 0) {
                let totalPoints = 0;
                for (let j = 0; j < nContours; j++)
                    totalPoints += nPointsStream.u255();
                if (totalPoints > 65536)
                    throw malformed('glyf', `glyph ${i} has too many points`);
                const flags = flagStream.bytes(totalPoints);
                let size = 0;
                for (let p = 0; p < totalPoints; p++)
                    size += tripletSize(flags[p] & 0x7f);
                glyphStream.skip(size);
                if (haveBbox)
                    bboxStream.skip(8);
                instructionStream.skip(glyphStream.u255());
            }
            else if (haveBbox) {
                throw malformed('glyf', `empty glyph ${i} has a bbox`);
            }
        }
    }
    /** Rebuilds glyph `i` from the positions `index` recorded. The bytes live until the next call. */
    buildAt(i, index) {
        const k = i * INDEX_STRIDE;
        this.nContourStream.pos = i * 2;
        this.nPointsStream.pos = index[k];
        this.flagStream.pos = index[k + 1];
        this.glyphStream.pos = index[k + 2];
        this.compositeStream.pos = index[k + 3];
        this.bboxStream.pos = index[k + 4];
        this.instructionStream.pos = index[k + 5];
        return this.buildNext(i);
    }
    /**
     * Rebuilds glyph `i`, the one the substreams are at, as ReconstructGlyf writes it, without the
     * padding. The bytes live until the next call.
     */
    buildNext(i) {
        const { nPointsStream, flagStream, glyphStream, compositeStream } = this;
        const { bboxStream, instructionStream, contourPoints, points, glyph } = this;
        glyph.length = 0;
        const haveBbox = this.haveBbox(i);
        const nContours = this.nContourStream.u16();
        if (nContours === 0xffff) {
            if (!haveBbox)
                throw malformed('glyf', `composite glyph ${i} has no bbox`);
            const start = compositeStream.pos;
            const haveInstructions = this.skipComposite();
            const compositeSize = compositeStream.pos - start;
            compositeStream.pos = start;
            const instructionSize = haveInstructions ? glyphStream.u255() : 0;
            glyph.u16(nContours);
            glyph.write(bboxStream.bytes(8));
            glyph.write(compositeStream.bytes(compositeSize));
            if (haveInstructions) {
                glyph.u16(instructionSize);
                glyph.write(instructionStream.bytes(instructionSize));
            }
        }
        else if (nContours > 0) {
            contourPoints.length = 0;
            let totalPoints = 0;
            for (let j = 0; j < nContours; j++) {
                const n = nPointsStream.u255();
                contourPoints.push(n);
                totalPoints += n;
            }
            if (totalPoints >= 1 << 27)
                throw malformed('glyf', `glyph ${i} has too many points`);
            const flags = flagStream.bytes(totalPoints);
            const overlap = this.overlapBitmap !== undefined && (this.overlapBitmap[i >> 3] & (0x80 >> (i & 7))) !== 0;
            points.decode(flags, glyphStream, totalPoints, overlap);
            const instructionSize = glyphStream.u255();
            glyph.u16(nContours);
            if (haveBbox) {
                glyph.write(bboxStream.bytes(8));
            }
            else {
                glyph.u16(points.xMin & 0xffff);
                glyph.u16(points.yMin & 0xffff);
                glyph.u16(points.xMax & 0xffff);
                glyph.u16(points.yMax & 0xffff);
            }
            let endPoint = -1;
            for (let j = 0; j < nContours; j++) {
                endPoint += contourPoints[j];
                if (endPoint >= 65536)
                    throw malformed('glyf', `glyph ${i} has too many points`);
                glyph.u16(endPoint);
            }
            glyph.u16(instructionSize);
            glyph.write(instructionStream.bytes(instructionSize));
            glyph.write(points.flags.subarray(0, points.flagLength));
            glyph.write(points.x.subarray(0, points.xLength));
            glyph.write(points.y.subarray(0, points.yLength));
        }
        else if (haveBbox) {
            throw malformed('glyf', `empty glyph ${i} has a bbox`);
        }
        return glyph.result();
    }
    haveBbox(i) {
        return (this.bboxBitmap[i >> 3] & (0x80 >> (i & 7))) !== 0;
    }
    // Passes the components of a composite glyph. True when instructions follow them.
    skipComposite() {
        const stream = this.compositeStream;
        let haveInstructions = false;
        let flags = MORE_COMPONENTS;
        while (flags & MORE_COMPONENTS) {
            flags = stream.u16();
            haveInstructions ||= (flags & WE_HAVE_INSTRUCTIONS) !== 0;
            let argSize = 2 + (flags & ARG_1_AND_2_ARE_WORDS ? 4 : 2);
            if (flags & WE_HAVE_A_SCALE)
                argSize += 2;
            else if (flags & WE_HAVE_AN_X_AND_Y_SCALE)
                argSize += 4;
            else if (flags & WE_HAVE_A_TWO_BY_TWO)
                argSize += 8;
            stream.skip(argSize);
        }
        return haveInstructions;
    }
}
// Bytes one point takes in the glyph stream, by its triplet code
function tripletSize(code) {
    return code < 84 ? 1 : code < 120 ? 2 : code < 124 ? 3 : 4;
}
/**
 * The points of one simple glyph: TripletDecode, ComputeBbox and StorePoints in one pass. Flags
 * with repeats, x and y deltas go to their own buffers. Coordinates wrap to int32 as in woff2.
 */
class PointBytes {
    flags = new Uint8Array(512);
    x = new Uint8Array(512);
    y = new Uint8Array(512);
    flagLength = 0;
    xLength = 0;
    yLength = 0;
    xMin = 0;
    yMin = 0;
    xMax = 0;
    yMax = 0;
    decode(flags, stream, n, overlap) {
        // at most 2 bytes per point in each buffer
        if (this.flags.length < 2 * n) {
            this.flags = new Uint8Array(2 * n);
            this.x = new Uint8Array(2 * n);
            this.y = new Uint8Array(2 * n);
        }
        const fb = this.flags;
        const xb = this.x;
        const yb = this.y;
        const data = stream.data;
        let p = stream.pos;
        const end = data.length;
        let nf = 0;
        let nx = 0;
        let ny = 0;
        let x = 0;
        let y = 0;
        let lastX = 0;
        let lastY = 0;
        let xMin = 0;
        let yMin = 0;
        let xMax = 0;
        let yMax = 0;
        let lastFlag = -1;
        let repeat = 0;
        for (let i = 0; i < n; i++) {
            let flag = flags[i];
            let out = flag >> 7 ? 0 : GLYF_ON_CURVE;
            flag &= 0x7f;
            const size = tripletSize(flag);
            if (p + size > end)
                throw malformed('glyf', 'point data is truncated');
            let dx;
            let dy;
            if (flag < 10) {
                dx = 0;
                dy = withSign(flag, ((flag & 14) << 7) + data[p]);
            }
            else if (flag < 20) {
                dx = withSign(flag, (((flag - 10) & 14) << 7) + data[p]);
                dy = 0;
            }
            else if (flag < 84) {
                const b0 = flag - 20;
                const b1 = data[p];
                dx = withSign(flag, 1 + (b0 & 0x30) + (b1 >> 4));
                dy = withSign(flag >> 1, 1 + ((b0 & 0x0c) << 2) + (b1 & 0x0f));
            }
            else if (flag < 120) {
                const b0 = flag - 84;
                dx = withSign(flag, 1 + (Math.trunc(b0 / 12) << 8) + data[p]);
                dy = withSign(flag >> 1, 1 + (((b0 % 12) >> 2) << 8) + data[p + 1]);
            }
            else if (flag < 124) {
                const b2 = data[p + 1];
                dx = withSign(flag, (data[p] << 4) + (b2 >> 4));
                dy = withSign(flag >> 1, ((b2 & 0x0f) << 8) + data[p + 2]);
            }
            else {
                dx = withSign(flag, (data[p] << 8) + data[p + 1]);
                dy = withSign(flag >> 1, (data[p + 2] << 8) + data[p + 3]);
            }
            p += size;
            x += dx;
            y += dy;
            const xi = x | 0;
            const yi = y | 0;
            if (i === 0) {
                xMin = xMax = xi;
                yMin = yMax = yi;
                if (overlap)
                    out |= GLYF_OVERLAP_SIMPLE;
            }
            else {
                if (xi < xMin)
                    xMin = xi;
                if (xi > xMax)
                    xMax = xi;
                if (yi < yMin)
                    yMin = yi;
                if (yi > yMax)
                    yMax = yi;
            }
            const ex = xi - lastX;
            const ey = yi - lastY;
            lastX = xi;
            lastY = yi;
            if (ex === 0) {
                out |= GLYF_THIS_X_IS_SAME;
            }
            else if (ex > -256 && ex < 256) {
                out |= GLYF_X_SHORT | (ex > 0 ? GLYF_THIS_X_IS_SAME : 0);
                xb[nx++] = ex < 0 ? -ex : ex;
            }
            else {
                xb[nx++] = ex >>> 8;
                xb[nx++] = ex;
            }
            if (ey === 0) {
                out |= GLYF_THIS_Y_IS_SAME;
            }
            else if (ey > -256 && ey < 256) {
                out |= GLYF_Y_SHORT | (ey > 0 ? GLYF_THIS_Y_IS_SAME : 0);
                yb[ny++] = ey < 0 ? -ey : ey;
            }
            else {
                yb[ny++] = ey >>> 8;
                yb[ny++] = ey;
            }
            if (out === lastFlag && repeat !== 255) {
                fb[nf - 1] |= GLYF_REPEAT;
                repeat++;
            }
            else {
                if (repeat !== 0)
                    fb[nf++] = repeat;
                fb[nf++] = out;
                repeat = 0;
            }
            lastFlag = out;
        }
        if (repeat !== 0)
            fb[nf++] = repeat;
        stream.pos = p;
        this.flagLength = nf;
        this.xLength = nx;
        this.yLength = ny;
        this.xMin = xMin;
        this.yMin = yMin;
        this.xMax = xMax;
        this.yMax = yMax;
    }
}
function withSign(flag, value) {
    return flag & 1 ? value : -value;
}
