// Brotli (RFC 7932) decoding into a buffer of known size.
// Ported from google/brotli js/decode.js v1.2.1 (MIT, Copyright Google Inc.); the whole output stays
// in memory, so there is no ring buffer. Large windows and compound dictionaries are not supported.
import { BitReader, buildHuffmanTable, huffmanTableSize, readSymbol } from './bits.js';
import { DICTIONARY_DEFLATE_BASE64, DICTIONARY_SIZE } from './brotli-dictionary.js';
import { CONTEXT_UTF_MAP, CONTEXT_UTF_RLE, TRANSFORM_PREFIX_SUFFIX, TRANSFORM_TRIPLETS, } from './brotli-tables.js';
import { inflateInto } from './inflate.js';
const CODE_LENGTH_CODE_ORDER = Uint8Array.of(1, 2, 3, 4, 0, 5, 17, 6, 16, 7, 8, 9, 10, 11, 12, 13, 14, 15);
const DISTANCE_SHORT_CODE_INDEX_OFFSET = Int32Array.of(0, 3, 2, 1, 0, 0, 0, 0, 0, 0, 3, 3, 3, 3, 3, 3);
const DISTANCE_SHORT_CODE_VALUE_OFFSET = Int32Array.of(0, 0, 0, 0, -1, 1, -2, 2, -3, 3, -1, 1, -2, 2, -3, 3);
// Code length code lengths: 4-bit peek to length << 16 | value.
const FIXED_TABLE = Int32Array.of(0x020000, 0x020004, 0x020003, 0x030002, 0x020000, 0x020004, 0x020003, 0x040001, 0x020000, 0x020004, 0x020003, 0x030002, 0x020000, 0x020004, 0x020003, 0x040005);
const BLOCK_LENGTH_OFFSET = Int32Array.of(1, 5, 9, 13, 17, 25, 33, 41, 49, 65, 81, 97, 113, 145, 177, 209, 241, 305, 369, 497, 753, 1265, 2289, 4337, 8433, 16625);
const BLOCK_LENGTH_N_BITS = Uint8Array.of(2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 7, 8, 9, 10, 11, 12, 13, 24);
const INSERT_LENGTH_N_BITS = Uint8Array.of(0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 9, 10, 12, 14, 24);
const COPY_LENGTH_N_BITS = Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7, 8, 9, 10, 24);
// RFC 7932 section 8: log2 of the word count for each word length.
const DICTIONARY_SIZE_BITS = Uint8Array.of(0, 0, 0, 0, 10, 10, 11, 11, 10, 10, 10, 10, 10, 9, 9, 8, 7, 7, 8, 7, 7, 6, 6, 5, 5);
const NUM_TRANSFORMS = 121;
const MAX_DISTANCE_ALPHABET = 16 + 120 + (48 << 3);
let tables;
let dictionary;
/** Decodes a Brotli stream; it must fill `out` exactly. Trailing input bytes are ignored. */
export function brotliDecodeInto(data, out) {
    tables ??= buildTables();
    const decoder = new BrotliDecoder(data, out, tables);
    decoder.begin();
    while (decoder.step()) { }
    decoder.end();
}
/**
 * `brotliDecodeInto` that awaits `pause` between metablocks once `pauseMs` of work has passed, so
 * a large stream does not hold the thread for the whole decode.
 */
export async function brotliDecodeIntoPausing(data, out, pause, pauseMs) {
    tables ??= buildTables();
    const decoder = new BrotliDecoder(data, out, tables);
    decoder.begin();
    let since = Date.now();
    while (decoder.step()) {
        if (Date.now() - since < pauseMs)
            continue;
        await pause();
        since = Date.now();
    }
    decoder.end();
}
/** The inflated RFC 7932 static dictionary. */
export function brotliDictionary() {
    // inflated on first use: most font streams never reference the dictionary
    if (!dictionary) {
        dictionary = new Uint8Array(DICTIONARY_SIZE);
        inflateInto(base64Bytes(DICTIONARY_DEFLATE_BASE64), dictionary, false, 'brotli dictionary');
    }
    return dictionary;
}
class BrotliDecoder {
    br;
    out;
    t;
    pos = 0;
    maxBackwardDistance = 0;
    metaBlockLength = 0;
    inputEnd = false;
    isUncompressed = false;
    isMetadata = false;
    rings = Int32Array.of(16, 15, 11, 4, 0, 0, 0, 0, 0, 0);
    distRbIdx = 3;
    blockTypeTables = [0, 1, 2].map(() => new Int32Array(huffmanTableSize(258)));
    blockLengthTables = [0, 1, 2].map(() => new Int32Array(huffmanTableSize(26)));
    numBlockTypes = new Int32Array(3);
    blockLength = new Int32Array(3);
    contextModes = new Uint8Array(0);
    contextMap = new Uint8Array(0);
    distContextMap = new Uint8Array(0);
    literalTreeGroup = new Int32Array(0);
    commandTreeGroup = new Int32Array(0);
    distanceTreeGroup = new Int32Array(0);
    trivialLiteralContext = false;
    contextMapSlice = 0;
    distContextMapSlice = 0;
    contextLookupOffset1 = 0;
    contextLookupOffset2 = 0;
    literalTreeIdx = 0;
    commandTreeIdx = 0;
    distancePostfixBits = 0;
    numDirectDistanceCodes = 0;
    distExtraBits = new Uint8Array(MAX_DISTANCE_ALPHABET);
    distOffset = new Int32Array(MAX_DISTANCE_ALPHABET);
    constructor(data, out, t) {
        this.br = new BitReader(data, 'brotli');
        this.out = out;
        this.t = t;
    }
    begin() {
        this.maxBackwardDistance = (1 << this.decodeWindowBits()) - 16;
    }
    /** Decodes one metablock. False when the stream has ended. */
    step() {
        const br = this.br;
        if (this.metaBlockLength < 0)
            throw br.error('metablock overflows');
        if (this.inputEnd)
            return false;
        this.readMetablockHeader();
        if (this.metaBlockLength === 0 && !this.isMetadata)
            return true;
        if (this.isUncompressed || this.isMetadata) {
            if (br.alignToByte() !== 0)
                throw br.error('padding bits are not zero');
            if (this.isMetadata) {
                for (let i = 0; i < this.metaBlockLength; i++)
                    br.bits(8);
            }
            else {
                if (this.pos + this.metaBlockLength > this.out.length)
                    throw br.error('output exceeds the expected size');
                br.readBytes(this.out, this.pos, this.metaBlockLength);
                this.pos += this.metaBlockLength;
            }
            this.metaBlockLength = 0;
            return true;
        }
        this.readHuffmanCodesAndContextMaps();
        this.decodeCommands();
        return true;
    }
    end() {
        const br = this.br;
        if (br.alignToByte() !== 0)
            throw br.error('padding bits are not zero');
        br.checkEnd();
        if (this.pos !== this.out.length)
            throw br.error('output is shorter than expected');
    }
    decodeWindowBits() {
        const br = this.br;
        if (br.bits(1) === 0)
            return 16;
        let n = br.bits(3);
        if (n !== 0)
            return 17 + n;
        n = br.bits(3);
        if (n === 1)
            throw br.error('large windows are not supported');
        return n !== 0 ? 8 + n : 17;
    }
    readMetablockHeader() {
        const br = this.br;
        this.inputEnd = br.bits(1) !== 0;
        this.metaBlockLength = 0;
        this.isUncompressed = false;
        this.isMetadata = false;
        if (this.inputEnd && br.bits(1) !== 0)
            return;
        const sizeNibbles = br.bits(2) + 4;
        if (sizeNibbles === 7) {
            this.isMetadata = true;
            if (br.bits(1) !== 0)
                throw br.error('reserved bit is set');
            const sizeBytes = br.bits(2);
            if (sizeBytes === 0)
                return;
            for (let i = 0; i < sizeBytes; i++) {
                const bits = br.bits(8);
                if (bits === 0 && i + 1 === sizeBytes && sizeBytes > 1)
                    throw br.error('exuberant metadata length');
                this.metaBlockLength += bits << (i * 8);
            }
        }
        else {
            for (let i = 0; i < sizeNibbles; i++) {
                const bits = br.bits(4);
                if (bits === 0 && i + 1 === sizeNibbles && sizeNibbles > 4)
                    throw br.error('exuberant metablock length');
                this.metaBlockLength += bits << (i * 4);
            }
        }
        this.metaBlockLength++;
        if (!this.inputEnd)
            this.isUncompressed = br.bits(1) !== 0;
    }
    decodeVarLenUnsignedByte() {
        const br = this.br;
        if (br.bits(1) === 0)
            return 0;
        const n = br.bits(3);
        return n === 0 ? 1 : br.bits(n) + (1 << n);
    }
    /** Reads a prefix code into table[offset] and returns its table size. */
    readHuffmanCode(alphabetSize, table, offset) {
        const br = this.br;
        const lengths = new Uint8Array(alphabetSize);
        const hskip = br.bits(2);
        if (hskip === 1) {
            const maxBits = 1 + log2floor(alphabetSize - 1);
            const numSymbols = br.bits(2) + 1;
            const symbols = new Int32Array(4);
            for (let i = 0; i < numSymbols; i++) {
                const symbol = br.bits(maxBits);
                if (symbol >= alphabetSize)
                    throw br.error('symbol out of range');
                for (let j = 0; j < i; j++)
                    if (symbols[j] === symbol)
                        throw br.error('duplicate simple code symbol');
                symbols[i] = symbol;
            }
            const histogramId = numSymbols === 4 ? 4 + br.bits(1) : numSymbols;
            if (histogramId === 1) {
                lengths[symbols[0]] = 1;
            }
            else if (histogramId === 2) {
                lengths[symbols[0]] = 1;
                lengths[symbols[1]] = 1;
            }
            else if (histogramId === 3) {
                lengths[symbols[0]] = 1;
                lengths[symbols[1]] = 2;
                lengths[symbols[2]] = 2;
            }
            else if (histogramId === 4) {
                for (let i = 0; i < 4; i++)
                    lengths[symbols[i]] = 2;
            }
            else {
                lengths[symbols[0]] = 1;
                lengths[symbols[1]] = 2;
                lengths[symbols[2]] = 3;
                lengths[symbols[3]] = 3;
            }
        }
        else {
            this.readComplexCodeLengths(hskip, alphabetSize, lengths);
        }
        const size = buildHuffmanTable(table, offset, lengths, alphabetSize, 0);
        if (size < 0)
            throw br.error('incomplete prefix code');
        return size;
    }
    readComplexCodeLengths(skip, numSymbols, lengths) {
        const br = this.br;
        const codeLengthCodeLengths = new Uint8Array(18);
        let space = 32;
        let numCodes = 0;
        for (let i = skip; i < 18; i++) {
            if (br.count < 4)
                br.fill();
            const entry = FIXED_TABLE[br.acc & 15];
            br.bits(entry >> 16);
            const v = entry & 0xffff;
            codeLengthCodeLengths[CODE_LENGTH_CODE_ORDER[i]] = v;
            if (v !== 0) {
                space -= 32 >> v;
                numCodes++;
                if (space <= 0)
                    break;
            }
        }
        if (space !== 0 && numCodes !== 1)
            throw br.error('bad code length code');
        const table = new Int32Array(huffmanTableSize(18));
        if (buildHuffmanTable(table, 0, codeLengthCodeLengths, 18, 0) < 0)
            throw br.error('bad code length code');
        let symbol = 0;
        let prevCodeLen = 8;
        let repeat = 0;
        let repeatCodeLen = 0;
        space = 32768;
        while (symbol < numSymbols && space > 0) {
            const codeLen = readSymbol(br, table, 0);
            if (codeLen < 16) {
                repeat = 0;
                lengths[symbol++] = codeLen;
                if (codeLen !== 0) {
                    prevCodeLen = codeLen;
                    space -= 32768 >> codeLen;
                }
                continue;
            }
            const extraBits = codeLen - 14;
            const newLen = codeLen === 16 ? prevCodeLen : 0;
            if (repeatCodeLen !== newLen) {
                repeat = 0;
                repeatCodeLen = newLen;
            }
            const oldRepeat = repeat;
            if (repeat > 0)
                repeat = (repeat - 2) << extraBits;
            repeat += br.bits(extraBits) + 3;
            const repeatDelta = repeat - oldRepeat;
            if (symbol + repeatDelta > numSymbols)
                throw br.error('code lengths overflow');
            lengths.fill(repeatCodeLen, symbol, symbol + repeatDelta);
            symbol += repeatDelta;
            if (repeatCodeLen !== 0)
                space -= repeatDelta << (15 - repeatCodeLen);
        }
        if (space !== 0)
            throw br.error('incomplete prefix code');
    }
    /** Decodes a context map and returns the number of trees it refers to. */
    decodeContextMap(map) {
        const br = this.br;
        const numTrees = this.decodeVarLenUnsignedByte() + 1;
        if (numTrees === 1) {
            map.fill(0);
            return 1;
        }
        const maxRunLengthPrefix = br.bits(1) !== 0 ? br.bits(4) + 1 : 0;
        const alphabetSize = numTrees + maxRunLengthPrefix;
        const table = new Int32Array(huffmanTableSize(alphabetSize));
        this.readHuffmanCode(alphabetSize, table, 0);
        let i = 0;
        while (i < map.length) {
            const code = readSymbol(br, table, 0);
            if (code === 0) {
                map[i++] = 0;
            }
            else if (code <= maxRunLengthPrefix) {
                const reps = (1 << code) + br.bits(code);
                if (i + reps > map.length)
                    throw br.error('context map overflows');
                map.fill(0, i, i + reps);
                i += reps;
            }
            else {
                map[i++] = code - maxRunLengthPrefix;
            }
        }
        if (br.bits(1) === 1)
            inverseMoveToFront(map);
        return numTrees;
    }
    readBlockLength(t) {
        const code = readSymbol(this.br, this.blockLengthTables[t], 0);
        return BLOCK_LENGTH_OFFSET[code] + this.br.bits(BLOCK_LENGTH_N_BITS[code]);
    }
    /** Reads the block switch for category t and returns the new block type. */
    decodeBlockTypeAndLength(t) {
        const rings = this.rings;
        const offset = 4 + t * 2;
        let blockType = readSymbol(this.br, this.blockTypeTables[t], 0);
        this.blockLength[t] = this.readBlockLength(t);
        if (blockType === 1)
            blockType = rings[offset + 1] + 1;
        else if (blockType === 0)
            blockType = rings[offset];
        else
            blockType -= 2;
        if (blockType >= this.numBlockTypes[t])
            blockType -= this.numBlockTypes[t];
        rings[offset] = rings[offset + 1];
        rings[offset + 1] = blockType;
        return blockType;
    }
    decodeLiteralBlockSwitch() {
        const type = this.decodeBlockTypeAndLength(0);
        this.contextMapSlice = type << 6;
        this.literalTreeIdx = this.contextMap[this.contextMapSlice];
        this.contextLookupOffset1 = this.contextModes[type] << 9;
        this.contextLookupOffset2 = this.contextLookupOffset1 + 256;
    }
    readMetablockPartition(t) {
        const n = this.decodeVarLenUnsignedByte() + 1;
        this.numBlockTypes[t] = n;
        if (n <= 1) {
            this.blockLength[t] = 1 << 28;
            return;
        }
        this.readHuffmanCode(n + 2, this.blockTypeTables[t], 0);
        this.readHuffmanCode(26, this.blockLengthTables[t], 0);
        this.blockLength[t] = this.readBlockLength(t);
    }
    readHuffmanCodesAndContextMaps() {
        const br = this.br;
        for (let t = 0; t < 3; t++)
            this.readMetablockPartition(t);
        this.distancePostfixBits = br.bits(2);
        this.numDirectDistanceCodes = br.bits(4) << this.distancePostfixBits;
        const numLiteralTypes = this.numBlockTypes[0];
        this.contextModes = new Uint8Array(numLiteralTypes);
        for (let i = 0; i < numLiteralTypes; i++)
            this.contextModes[i] = br.bits(2);
        this.contextMap = new Uint8Array(numLiteralTypes << 6);
        const numLiteralTrees = this.decodeContextMap(this.contextMap);
        this.trivialLiteralContext = true;
        for (let j = 0; j < this.contextMap.length; j++) {
            if (this.contextMap[j] !== j >> 6) {
                this.trivialLiteralContext = false;
                break;
            }
        }
        this.distContextMap = new Uint8Array(this.numBlockTypes[2] << 2);
        const numDistTrees = this.decodeContextMap(this.distContextMap);
        this.literalTreeGroup = this.decodeTreeGroup(256, numLiteralTrees);
        this.commandTreeGroup = this.decodeTreeGroup(704, this.numBlockTypes[1]);
        const distanceAlphabetSize = 16 + this.numDirectDistanceCodes + (48 << this.distancePostfixBits);
        this.distanceTreeGroup = this.decodeTreeGroup(distanceAlphabetSize, numDistTrees);
        this.calculateDistanceLut(distanceAlphabetSize);
        this.contextMapSlice = 0;
        this.distContextMapSlice = 0;
        this.contextLookupOffset1 = this.contextModes[0] << 9;
        this.contextLookupOffset2 = this.contextLookupOffset1 + 256;
        this.literalTreeIdx = 0;
        this.commandTreeIdx = 0;
        this.rings.set([1, 0, 1, 0, 1, 0], 4);
    }
    /** Tree i's table starts at group[i]. */
    decodeTreeGroup(alphabetSize, n) {
        const group = new Int32Array(n + n * huffmanTableSize(alphabetSize));
        let next = n;
        for (let i = 0; i < n; i++) {
            group[i] = next;
            next += this.readHuffmanCode(alphabetSize, group, next);
        }
        return group;
    }
    calculateDistanceLut(alphabetSize) {
        const npostfix = this.distancePostfixBits;
        const ndirect = this.numDirectDistanceCodes;
        const postfix = 1 << npostfix;
        let bits = 1;
        let half = 0;
        let i = 16;
        for (let j = 0; j < ndirect; j++, i++) {
            this.distExtraBits[i] = 0;
            this.distOffset[i] = j + 1;
        }
        while (i < alphabetSize) {
            const base = ndirect + ((((2 + half) << bits) - 4) << npostfix) + 1;
            for (let j = 0; j < postfix; j++, i++) {
                this.distExtraBits[i] = bits;
                this.distOffset[i] = base + j;
            }
            bits += half;
            half ^= 1;
        }
    }
    decodeCommands() {
        const br = this.br;
        const out = this.out;
        const { cmdLookup, contextLookup } = this.t;
        const rings = this.rings;
        while (this.metaBlockLength > 0) {
            if (this.blockLength[1] === 0)
                this.commandTreeIdx = this.decodeBlockTypeAndLength(1);
            this.blockLength[1]--;
            const cmd = readSymbol(br, this.commandTreeGroup, this.commandTreeGroup[this.commandTreeIdx]) << 2;
            const extraBits = cmdLookup[cmd];
            const insertLength = cmdLookup[cmd + 1] + br.bits(extraBits & 0xff);
            const copyLength = cmdLookup[cmd + 2] + br.bits(extraBits >> 8);
            let distanceCode = cmdLookup[cmd + 3];
            if (this.pos + insertLength > out.length)
                throw br.error('output exceeds the expected size');
            if (this.trivialLiteralContext) {
                for (let j = 0; j < insertLength; j++) {
                    if (this.blockLength[0] === 0)
                        this.decodeLiteralBlockSwitch();
                    this.blockLength[0]--;
                    const group = this.literalTreeGroup;
                    out[this.pos++] = readSymbol(br, group, group[this.literalTreeIdx]);
                }
            }
            else {
                let prevByte1 = this.pos > 0 ? out[this.pos - 1] : 0;
                let prevByte2 = this.pos > 1 ? out[this.pos - 2] : 0;
                for (let j = 0; j < insertLength; j++) {
                    if (this.blockLength[0] === 0)
                        this.decodeLiteralBlockSwitch();
                    const context = contextLookup[this.contextLookupOffset1 + prevByte1] |
                        contextLookup[this.contextLookupOffset2 + prevByte2];
                    const treeIdx = this.contextMap[this.contextMapSlice + context];
                    this.blockLength[0]--;
                    prevByte2 = prevByte1;
                    const group = this.literalTreeGroup;
                    prevByte1 = readSymbol(br, group, group[treeIdx]);
                    out[this.pos++] = prevByte1;
                }
            }
            this.metaBlockLength -= insertLength;
            if (this.metaBlockLength <= 0)
                break;
            let distance;
            if (distanceCode < 0) {
                distance = rings[this.distRbIdx];
            }
            else {
                if (this.blockLength[2] === 0)
                    this.distContextMapSlice = this.decodeBlockTypeAndLength(2) << 2;
                this.blockLength[2]--;
                const treeIdx = this.distContextMap[this.distContextMapSlice + distanceCode];
                const group = this.distanceTreeGroup;
                distanceCode = readSymbol(br, group, group[treeIdx]);
                if (distanceCode < 16) {
                    const index = (this.distRbIdx + DISTANCE_SHORT_CODE_INDEX_OFFSET[distanceCode]) & 3;
                    distance = rings[index] + DISTANCE_SHORT_CODE_VALUE_OFFSET[distanceCode];
                    if (distance <= 0)
                        throw br.error('bad distance');
                }
                else {
                    const bits = br.bits(this.distExtraBits[distanceCode]);
                    distance = this.distOffset[distanceCode] + (bits << this.distancePostfixBits);
                }
            }
            const maxDistance = Math.min(this.pos, this.maxBackwardDistance);
            if (distance > maxDistance) {
                this.copyDictionaryWord(distance - maxDistance - 1, copyLength);
                continue;
            }
            if (distanceCode > 0) {
                this.distRbIdx = (this.distRbIdx + 1) & 3;
                rings[this.distRbIdx] = distance;
            }
            if (copyLength > this.metaBlockLength)
                throw br.error('copy overflows the metablock');
            if (this.pos + copyLength > out.length)
                throw br.error('output exceeds the expected size');
            const start = this.pos;
            const end = start + copyLength;
            // copyWithin costs more than a loop for the short copies most commands make
            if (distance >= copyLength && copyLength > 32) {
                out.copyWithin(start, start - distance, end - distance);
            }
            else {
                for (let p = start; p < end; p++)
                    out[p] = out[p - distance];
            }
            this.pos = end;
            this.metaBlockLength -= copyLength;
        }
    }
    copyDictionaryWord(address, wordLength) {
        const br = this.br;
        if (wordLength > 24)
            throw br.error('bad dictionary reference');
        const shift = DICTIONARY_SIZE_BITS[wordLength];
        if (shift === 0)
            throw br.error('bad dictionary reference');
        const wordIdx = address & ((1 << shift) - 1);
        const transformIdx = address >> shift;
        if (transformIdx >= NUM_TRANSFORMS)
            throw br.error('bad dictionary reference');
        const offset = this.t.dictionaryOffsets[wordLength] + wordIdx * wordLength;
        const len = this.transformWord(offset, wordLength, transformIdx);
        this.pos += len;
        this.metaBlockLength -= len;
    }
    transformWord(srcOffset, wordLen, transformIdx) {
        const out = this.out;
        const { prefixSuffix, prefixSuffixHeads, triplets } = this.t;
        const dictionary = brotliDictionary();
        const start = this.pos;
        let o = start;
        const prefixIdx = triplets[3 * transformIdx];
        const type = triplets[3 * transformIdx + 1];
        const suffixIdx = triplets[3 * transformIdx + 2];
        let omitFirst = type - 11;
        let omitLast = type;
        if (omitFirst < 1 || omitFirst > 9)
            omitFirst = 0;
        if (omitLast < 1 || omitLast > 9)
            omitLast = 0;
        let len = wordLen;
        if (omitFirst > len)
            omitFirst = len;
        len -= omitFirst + omitLast;
        const prefixEnd = prefixSuffixHeads[prefixIdx + 1];
        const suffixEnd = prefixSuffixHeads[suffixIdx + 1];
        const total = prefixEnd -
            prefixSuffixHeads[prefixIdx] +
            Math.max(len, 0) +
            suffixEnd -
            prefixSuffixHeads[suffixIdx];
        if (start + total > out.length)
            throw this.br.error('output exceeds the expected size');
        for (let p = prefixSuffixHeads[prefixIdx]; p < prefixEnd; p++)
            out[o++] = prefixSuffix[p];
        for (let i = 0, d = srcOffset + omitFirst; i < len; i++)
            out[o++] = dictionary[d++];
        if (type === 10 || type === 11) {
            // Uppercase the first character (10) or all of them (11), UTF-8 aware.
            let u = o - Math.max(len, 0);
            let left = type === 10 ? 1 : len;
            while (left > 0) {
                const c0 = out[u];
                if (c0 < 0xc0) {
                    if (c0 >= 97 && c0 <= 122)
                        out[u] = c0 ^ 32;
                    u += 1;
                    left -= 1;
                }
                else if (c0 < 0xe0) {
                    out[u + 1] = out[u + 1] ^ 32;
                    u += 2;
                    left -= 2;
                }
                else {
                    out[u + 2] = out[u + 2] ^ 5;
                    u += 3;
                    left -= 3;
                }
            }
        }
        for (let p = prefixSuffixHeads[suffixIdx]; p < suffixEnd; p++)
            out[o++] = prefixSuffix[p];
        return o - start;
    }
}
function log2floor(i) {
    return 31 - Math.clz32(i);
}
function inverseMoveToFront(v) {
    const mtf = new Uint8Array(256);
    for (let i = 0; i < 256; i++)
        mtf[i] = i;
    for (let i = 0; i < v.length; i++) {
        const index = v[i];
        const value = mtf[index];
        v[i] = value;
        if (index !== 0) {
            mtf.copyWithin(1, 0, index);
            mtf[0] = value;
        }
    }
}
function buildTables() {
    const cmdLookup = new Int32Array(704 * 4);
    const insertLengthOffsets = new Int32Array(24);
    const copyLengthOffsets = new Int32Array(24);
    copyLengthOffsets[0] = 2;
    for (let i = 0; i < 23; i++) {
        insertLengthOffsets[i + 1] = insertLengthOffsets[i] + (1 << INSERT_LENGTH_N_BITS[i]);
        copyLengthOffsets[i + 1] = copyLengthOffsets[i] + (1 << COPY_LENGTH_N_BITS[i]);
    }
    for (let cmdCode = 0; cmdCode < 704; cmdCode++) {
        let rangeIdx = cmdCode >> 6;
        // Command codes below 128 reuse the last distance; a negative context marks them.
        let distanceContextOffset = -4;
        if (rangeIdx >= 2) {
            rangeIdx -= 2;
            distanceContextOffset = 0;
        }
        const insertCode = (((0x29850 >> (rangeIdx * 2)) & 3) << 3) | ((cmdCode >> 3) & 7);
        const copyCode = (((0x26244 >> (rangeIdx * 2)) & 3) << 3) | (cmdCode & 7);
        const copyLengthOffset = copyLengthOffsets[copyCode];
        const index = cmdCode * 4;
        cmdLookup[index] = INSERT_LENGTH_N_BITS[insertCode] | (COPY_LENGTH_N_BITS[copyCode] << 8);
        cmdLookup[index + 1] = insertLengthOffsets[insertCode];
        cmdLookup[index + 2] = copyLengthOffset;
        cmdLookup[index + 3] = distanceContextOffset + Math.min(copyLengthOffset, 5) - 2;
    }
    // Literal context lookup: four modes (LSB6, MSB6, UTF8, signed) of two 256-entry halves.
    const lookup = new Int32Array(2048);
    for (let i = 0; i < 256; i++) {
        lookup[i] = i & 0x3f;
        lookup[512 + i] = i >> 2;
        lookup[1792 + i] = 2 + (i >> 6);
    }
    for (let i = 0; i < 128; i++)
        lookup[1024 + i] = 4 * (CONTEXT_UTF_MAP.charCodeAt(i) - 32);
    for (let i = 0; i < 64; i++) {
        lookup[1152 + i] = i & 1;
        lookup[1216 + i] = 2 + (i & 1);
    }
    let offset = 1280;
    for (let k = 0; k < 19; k++) {
        const rep = CONTEXT_UTF_RLE.charCodeAt(k) - 32;
        for (let i = 0; i < rep; i++)
            lookup[offset++] = k & 3;
    }
    for (let i = 0; i < 16; i++) {
        lookup[1792 + i] = 1;
        lookup[2032 + i] = 6;
    }
    lookup[1792] = 0;
    lookup[2047] = 7;
    for (let i = 0; i < 256; i++)
        lookup[1536 + i] = lookup[1792 + i] << 3;
    const prefixSuffix = new Uint8Array(TRANSFORM_PREFIX_SUFFIX.length);
    const prefixSuffixHeads = new Int32Array(51);
    let head = 1;
    let j = 0;
    for (let i = 0; i < TRANSFORM_PREFIX_SUFFIX.length; i++) {
        const c = TRANSFORM_PREFIX_SUFFIX.charCodeAt(i);
        if (c === 35)
            prefixSuffixHeads[head++] = j;
        else
            prefixSuffix[j++] = c;
    }
    const triplets = new Int32Array(NUM_TRANSFORMS * 3);
    for (let i = 0; i < triplets.length; i++)
        triplets[i] = TRANSFORM_TRIPLETS.charCodeAt(i) - 32;
    const dictionaryOffsets = new Int32Array(25);
    let pos = 0;
    for (let len = 0; len < 25; len++) {
        dictionaryOffsets[len] = pos;
        const bits = DICTIONARY_SIZE_BITS[len];
        if (bits !== 0)
            pos += len << bits;
    }
    return {
        cmdLookup,
        contextLookup: lookup,
        dictionaryOffsets,
        prefixSuffix: prefixSuffix.subarray(0, j),
        prefixSuffixHeads,
        triplets,
    };
}
function base64Bytes(text) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const values = new Uint8Array(128);
    for (let i = 0; i < 64; i++)
        values[alphabet.charCodeAt(i)] = i;
    let length = text.length;
    while (length > 0 && text.charCodeAt(length - 1) === 61)
        length--;
    const bytes = new Uint8Array((length * 3) >> 2);
    let acc = 0;
    let bits = 0;
    let o = 0;
    for (let i = 0; i < length; i++) {
        acc = ((acc << 6) | values[text.charCodeAt(i)]) & 0xffffff;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            bytes[o++] = (acc >> bits) & 0xff;
        }
    }
    return bytes;
}
