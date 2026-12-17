// Unicode Bidirectional Algorithm (UAX #9), ported from unicode-bidi (servo/unicode-bidi 9a8c7b0,
// MIT side of its dual license) and checked against the UAX #9 reference behaviour. Characters
// removed by rule X9 are left out of the weak and neutral rules and get the level of the
// character before them afterwards.
import { BC_AL, BC_AN, BC_B, BC_BN, BC_CS, BC_EN, BC_ES, BC_ET, BC_FSI, BC_L, BC_LRE, BC_LRI, BC_LRO, BC_NSM, BC_ON, BC_PDF, BC_PDI, BC_R, BC_RLE, BC_RLI, BC_RLO, BC_S, BC_WS, BIDI_AUTO, MAX_EXPLICIT_LEVEL, } from './classes.js';
import { bidiBracket, bidiClass } from './tables.js';
const STACK_SIZE = MAX_EXPLICIT_LEVEL + 2;
const BRACKET_STACK_SIZE = 63; // BD16
const OVERRIDE_NONE = 0;
const OVERRIDE_LTR = 1;
const OVERRIDE_RTL = 2;
const NO_MATCH = -1;
/** @frameLoop */
function isIsolateInitiator(c) {
    return c === BC_LRI || c === BC_RLI || c === BC_FSI;
}
/** Classes dropped by rule X9.
 *
 * @frameLoop
 */
function isRemovedByX9(c) {
    return (c === BC_RLE || c === BC_LRE || c === BC_RLO || c === BC_LRO || c === BC_PDF || c === BC_BN);
}
/** Neutral or isolate formatting character (NI).
 *
 * @frameLoop
 */
function isNeutral(c) {
    return (c === BC_B ||
        c === BC_S ||
        c === BC_WS ||
        c === BC_ON ||
        c === BC_FSI ||
        c === BC_LRI ||
        c === BC_RLI ||
        c === BC_PDI);
}
/**
 * Resolves embedding levels (rules P2 to I2) and visual order (L1 and L2) of one paragraph at a
 * time. All buffers are sized once by `ensureCapacity`, so `resolveRange` and `reorderLine` do not
 * allocate. Growing the capacity replaces the arrays, so read them again afterwards.
 *
 * Fill `classes` and `bracket` (with `loadText`, or by hand from Bidi_Class values) before
 * calling `resolveRange`. Libass runs FriBidi once per paragraph and does the same here: the
 * caller splits the text after each BC_B character.
 */
export class BidiResolver {
    /** Bidi_Class of each character, BC_* values. */
    classes = new Uint8Array(0);
    /** Bracket identity from `bidiBracket`, 0 for characters that are not paired brackets. */
    bracket = new Int32Array(0);
    /** Embedding levels after `resolveRange`. */
    levels = new Uint8Array(0);
    /** Levels after rule L1 for the line given to `reorderLine`. */
    lineLevels = new Uint8Array(0);
    /** Level of the last resolved paragraph. */
    paragraphLevel = 0;
    capacity = 0;
    matchPdi = new Int32Array(0); // isolate initiator -> its PDI
    matchInitiator = new Int32Array(0); // PDI -> its isolate initiator
    compact = new Int32Array(0); // character -> index among kept characters, or -1
    kept = new Int32Array(0); // kept index -> character
    keptClass = new Uint8Array(0);
    keptLevel = new Uint8Array(0);
    runStart = new Int32Array(0);
    runEnd = new Int32Array(0);
    runCount = 0;
    runOf = new Int32Array(0); // kept index -> level run
    sequence = new Int32Array(0);
    seqClass = new Uint8Array(0);
    seqOriginal = new Uint8Array(0); // classes before rule W1
    pairClose = new Int32Array(0);
    isolateStack = new Int32Array(0);
    stackLevel = new Uint8Array(STACK_SIZE);
    stackOverride = new Uint8Array(STACK_SIZE);
    stackIsolate = new Uint8Array(STACK_SIZE);
    bracketId = new Int32Array(BRACKET_STACK_SIZE);
    bracketPos = new Int32Array(BRACKET_STACK_SIZE);
    constructor(capacity = 256) {
        this.ensureCapacity(capacity);
    }
    /** Makes room for `length` characters. Existing contents are kept. */
    ensureCapacity(length) {
        if (length <= this.capacity)
            return;
        const size = Math.max(length, this.capacity * 2);
        const used = this.capacity;
        this.classes = grow8(this.classes, size, used);
        this.levels = grow8(this.levels, size, used);
        this.lineLevels = grow8(this.lineLevels, size, used);
        this.bracket = grow32(this.bracket, size, used);
        this.matchPdi = new Int32Array(size);
        this.matchInitiator = new Int32Array(size);
        this.compact = new Int32Array(size);
        this.kept = new Int32Array(size);
        this.keptClass = new Uint8Array(size);
        this.keptLevel = new Uint8Array(size);
        this.runStart = new Int32Array(size);
        this.runEnd = new Int32Array(size);
        this.runOf = new Int32Array(size);
        this.sequence = new Int32Array(size);
        this.seqClass = new Uint8Array(size);
        this.seqOriginal = new Uint8Array(size);
        this.pairClose = new Int32Array(size);
        this.isolateStack = new Int32Array(size);
        this.capacity = size;
    }
    /**
     * Reads the Bidi_Class and bracket identity of `length` code points.
     *
     * @frameLoop
     */
    loadText(codePoints, length) {
        for (let i = 0; i < length; i++) {
            const cp = codePoints[i];
            const c = bidiClass(cp);
            this.classes[i] = c;
            this.bracket[i] = c === BC_ON ? bidiBracket(cp) : 0;
        }
    }
    /**
     * Resolves the levels of characters `start` to `end` as one paragraph (BC_B is not treated as a
     * paragraph break here). `direction` is BIDI_LTR, BIDI_RTL or BIDI_AUTO. Brackets are matched
     * (N0) only when `matchBrackets` is set, which libass leaves off by default. Returns the
     * paragraph level and fills `levels`.
     *
     * @frameLoop
     */
    resolveRange(start, end, direction, matchBrackets) {
        this.matchIsolates(start, end);
        let paragraphLevel = direction;
        if (direction === BIDI_AUTO)
            paragraphLevel = this.firstStrong(start, end) === 1 ? 1 : 0;
        this.paragraphLevel = paragraphLevel;
        const keptCount = this.resolveExplicit(start, end, paragraphLevel);
        this.buildRuns(keptCount);
        this.resolveSequences(keptCount, paragraphLevel, matchBrackets);
        for (let i = start; i < end; i++) {
            if (this.compact[i] < 0) {
                this.levels[i] = i > start ? this.levels[i - 1] : paragraphLevel;
            }
        }
        return paragraphLevel;
    }
    /**
     * Applies rule L1 to the line `start` to `end` into `lineLevels`, then rule L2: `out[outStart + v]`
     * becomes the character shown at visual position `v`. Characters removed by X9 stay in the map.
     *
     * @frameLoop
     */
    reorderLine(start, end, paragraphLevel, out, outStart) {
        let reset = true;
        for (let i = end - 1; i >= start; i--) {
            const c = this.classes[i];
            let level = this.levels[i];
            if (c === BC_B || c === BC_S) {
                reset = true;
                level = paragraphLevel;
            }
            else if (reset &&
                (c === BC_WS || isIsolateInitiator(c) || c === BC_PDI || isRemovedByX9(c))) {
                level = paragraphLevel;
            }
            else {
                reset = false;
            }
            this.lineLevels[i] = level;
        }
        let highest = 0;
        let lowestOdd = 256;
        for (let i = start; i < end; i++) {
            const level = this.lineLevels[i];
            if (level > highest)
                highest = level;
            if (level & 1 && level < lowestOdd)
                lowestOdd = level;
            out[outStart + i - start] = i;
        }
        // L2: from the highest level down to the lowest odd one, reverse every run at that level or above.
        for (let level = highest; level >= lowestOdd; level--) {
            let i = start;
            while (i < end) {
                if (this.lineLevels[i] < level) {
                    i++;
                    continue;
                }
                let j = i + 1;
                while (j < end && this.lineLevels[j] >= level)
                    j++;
                let a = outStart + i - start;
                let b = outStart + j - 1 - start;
                while (a < b) {
                    const t = out[a];
                    out[a] = out[b];
                    out[b] = t;
                    a++;
                    b--;
                }
                i = j;
            }
        }
    }
    // BD9: pairs every isolate initiator with its PDI.
    /** @frameLoop */
    matchIsolates(start, end) {
        let depth = 0;
        for (let i = start; i < end; i++) {
            const c = this.classes[i];
            this.matchPdi[i] = NO_MATCH;
            this.matchInitiator[i] = NO_MATCH;
            if (isIsolateInitiator(c)) {
                this.isolateStack[depth++] = i;
            }
            else if (c === BC_PDI && depth > 0) {
                const initiator = this.isolateStack[--depth];
                this.matchPdi[initiator] = i;
                this.matchInitiator[i] = initiator;
            }
        }
    }
    // P2 and P3: 0 for L, 1 for R or AL, -1 when there is no strong character. Isolates are skipped.
    /** @frameLoop */
    firstStrong(from, to) {
        let i = from;
        while (i < to) {
            const c = this.classes[i];
            if (c === BC_L)
                return 0;
            if (c === BC_R || c === BC_AL)
                return 1;
            if (isIsolateInitiator(c)) {
                const pdi = this.matchPdi[i];
                if (pdi < 0)
                    return -1;
                i = pdi;
            }
            i++;
        }
        return -1;
    }
    // X1 to X9. Fills the kept arrays and returns how many characters are kept.
    /** @frameLoop */
    resolveExplicit(start, end, paragraphLevel) {
        let depth = 0;
        this.stackLevel[0] = paragraphLevel;
        this.stackOverride[0] = OVERRIDE_NONE;
        this.stackIsolate[0] = 0;
        let overflowIsolates = 0;
        let overflowEmbeddings = 0;
        let validIsolates = 0;
        let count = 0;
        for (let i = start; i < end; i++) {
            const c = this.classes[i];
            this.compact[i] = NO_MATCH;
            let keptClass = c;
            let level = this.stackLevel[depth];
            let keep = true;
            if (c === BC_RLE || c === BC_LRE || c === BC_RLO || c === BC_LRO) {
                keep = false;
                const rtl = c === BC_RLE || c === BC_RLO;
                const next = rtl ? (level + 1) | 1 : (level + 2) & ~1;
                if (next <= MAX_EXPLICIT_LEVEL && overflowIsolates === 0 && overflowEmbeddings === 0) {
                    depth++;
                    this.stackLevel[depth] = next;
                    this.stackOverride[depth] =
                        c === BC_RLO ? OVERRIDE_RTL : c === BC_LRO ? OVERRIDE_LTR : OVERRIDE_NONE;
                    this.stackIsolate[depth] = 0;
                }
                else if (overflowIsolates === 0) {
                    overflowEmbeddings++;
                }
            }
            else if (isIsolateInitiator(c)) {
                const override = this.stackOverride[depth];
                if (override === OVERRIDE_RTL)
                    keptClass = BC_R;
                else if (override === OVERRIDE_LTR)
                    keptClass = BC_L;
                let rtl = c === BC_RLI;
                if (c === BC_FSI) {
                    const pdi = this.matchPdi[i];
                    rtl = this.firstStrong(i + 1, pdi >= 0 ? pdi : end) === 1;
                }
                const next = rtl ? (level + 1) | 1 : (level + 2) & ~1;
                if (next <= MAX_EXPLICIT_LEVEL && overflowIsolates === 0 && overflowEmbeddings === 0) {
                    validIsolates++;
                    this.pushKept(count++, i, keptClass, level);
                    depth++;
                    this.stackLevel[depth] = next;
                    this.stackOverride[depth] = OVERRIDE_NONE;
                    this.stackIsolate[depth] = 1;
                    continue;
                }
                overflowIsolates++;
            }
            else if (c === BC_PDI) {
                if (overflowIsolates > 0) {
                    overflowIsolates--;
                }
                else if (validIsolates > 0) {
                    overflowEmbeddings = 0;
                    while (this.stackIsolate[depth] === 0)
                        depth--;
                    depth--;
                    validIsolates--;
                }
                level = this.stackLevel[depth];
                const override = this.stackOverride[depth];
                if (override === OVERRIDE_RTL)
                    keptClass = BC_R;
                else if (override === OVERRIDE_LTR)
                    keptClass = BC_L;
            }
            else if (c === BC_PDF) {
                keep = false;
                if (overflowIsolates > 0) {
                    // The matching initiator overflowed too.
                }
                else if (overflowEmbeddings > 0) {
                    overflowEmbeddings--;
                }
                else if (this.stackIsolate[depth] === 0 && depth >= 1) {
                    depth--;
                }
            }
            else if (c === BC_B) {
                level = paragraphLevel;
            }
            else if (c === BC_BN) {
                keep = false;
            }
            else {
                const override = this.stackOverride[depth];
                if (override === OVERRIDE_RTL)
                    keptClass = BC_R;
                else if (override === OVERRIDE_LTR)
                    keptClass = BC_L;
            }
            if (keep)
                this.pushKept(count++, i, keptClass, level);
        }
        return count;
    }
    /** @frameLoop */
    pushKept(k, i, c, level) {
        this.compact[i] = k;
        this.kept[k] = i;
        this.keptClass[k] = c;
        this.keptLevel[k] = level;
    }
    // BD7: level runs over the kept characters.
    /** @frameLoop */
    buildRuns(count) {
        this.runCount = 0;
        let runStart = 0;
        for (let k = 1; k <= count; k++) {
            if (k === count || this.keptLevel[k] !== this.keptLevel[runStart]) {
                const r = this.runCount++;
                this.runStart[r] = runStart;
                this.runEnd[r] = k;
                for (let x = runStart; x < k; x++)
                    this.runOf[x] = r;
                runStart = k;
            }
        }
    }
    // BD13 and X10: isolating run sequences, then rules W1 to I2 on each.
    /** @frameLoop */
    resolveSequences(count, paragraphLevel, matchBrackets) {
        for (let r = 0; r < this.runCount; r++) {
            const first = this.runStart[r];
            const firstChar = this.kept[first];
            if (this.classes[firstChar] === BC_PDI &&
                this.matchInitiator[firstChar] >= 0) {
                continue; // continues the sequence of its isolate initiator
            }
            let length = 0;
            let run = r;
            for (;;) {
                const a = this.runStart[run];
                const b = this.runEnd[run];
                for (let k = a; k < b; k++)
                    this.sequence[length++] = k;
                const last = this.kept[b - 1];
                if (!isIsolateInitiator(this.classes[last]))
                    break;
                const pdi = this.matchPdi[last];
                if (pdi < 0)
                    break;
                const k = this.compact[pdi];
                if (k < 0 || this.runStart[this.runOf[k]] !== k)
                    break;
                run = this.runOf[k];
            }
            this.resolveSequence(length, count, paragraphLevel, matchBrackets);
        }
    }
    /** @frameLoop */
    resolveSequence(length, count, paragraphLevel, matchBrackets) {
        const seq = this.sequence;
        const cls = this.seqClass;
        const level = this.keptLevel[seq[0]];
        // X10: start and end of sequence types.
        const firstKept = seq[0];
        const lastKept = seq[length - 1];
        const before = firstKept > 0 ? this.keptLevel[firstKept - 1] : paragraphLevel;
        const lastChar = this.kept[lastKept];
        let after = paragraphLevel;
        if (!isIsolateInitiator(this.classes[lastChar]) && lastKept + 1 < count) {
            after = this.keptLevel[lastKept + 1];
        }
        const sos = (Math.max(level, before) & 1) === 1 ? BC_R : BC_L;
        const eos = (Math.max(level, after) & 1) === 1 ? BC_R : BC_L;
        const embedding = (level & 1) === 1 ? BC_R : BC_L;
        for (let j = 0; j < length; j++) {
            const c = this.keptClass[seq[j]];
            cls[j] = c;
            this.seqOriginal[j] = c;
        }
        // W1: NSM takes the class before it.
        let previous = sos;
        for (let j = 0; j < length; j++) {
            if (cls[j] === BC_NSM) {
                cls[j] = isIsolateInitiator(previous) || previous === BC_PDI ? BC_ON : previous;
            }
            previous = cls[j];
        }
        // W2: EN after AL becomes AN. W3: AL becomes R.
        let lastStrong = sos;
        for (let j = 0; j < length; j++) {
            const c = cls[j];
            if (c === BC_L || c === BC_R || c === BC_AL)
                lastStrong = c;
            else if (c === BC_EN && lastStrong === BC_AL)
                cls[j] = BC_AN;
        }
        for (let j = 0; j < length; j++) {
            if (cls[j] === BC_AL)
                cls[j] = BC_R;
        }
        // W4: a single separator between two numbers of the same type.
        for (let j = 1; j < length - 1; j++) {
            const c = cls[j];
            const a = cls[j - 1];
            const b = cls[j + 1];
            if (c === BC_ES && a === BC_EN && b === BC_EN)
                cls[j] = BC_EN;
            else if (c === BC_CS && a === b && (a === BC_EN || a === BC_AN))
                cls[j] = a;
        }
        // W5: terminators next to EN become EN.
        for (let j = 0; j < length; j++) {
            if (cls[j] !== BC_ET)
                continue;
            let e = j + 1;
            while (e < length && cls[e] === BC_ET)
                e++;
            const nextToEn = (j > 0 && cls[j - 1] === BC_EN) || (e < length && cls[e] === BC_EN);
            if (nextToEn)
                for (let x = j; x < e; x++)
                    cls[x] = BC_EN;
            j = e - 1;
        }
        // W6: remaining separators and terminators become ON.
        for (let j = 0; j < length; j++) {
            const c = cls[j];
            if (c === BC_ES || c === BC_ET || c === BC_CS)
                cls[j] = BC_ON;
        }
        // W7: EN after L becomes L.
        lastStrong = sos;
        for (let j = 0; j < length; j++) {
            const c = cls[j];
            if (c === BC_L || c === BC_R)
                lastStrong = c;
            else if (c === BC_EN && lastStrong === BC_L)
                cls[j] = BC_L;
        }
        if (matchBrackets)
            this.resolveBrackets(length, sos, embedding);
        // N1 and N2.
        for (let j = 0; j < length; j++) {
            if (!isNeutral(cls[j]))
                continue;
            let e = j + 1;
            while (e < length && isNeutral(cls[e]))
                e++;
            let leading = j > 0 ? cls[j - 1] : sos;
            let trailing = e < length ? cls[e] : eos;
            if (leading === BC_EN || leading === BC_AN)
                leading = BC_R;
            if (trailing === BC_EN || trailing === BC_AN)
                trailing = BC_R;
            const resolved = leading === trailing ? leading : embedding;
            for (let x = j; x < e; x++)
                cls[x] = resolved;
            j = e - 1;
        }
        // I1 and I2.
        for (let j = 0; j < length; j++) {
            const c = cls[j];
            let resolved = level;
            if ((level & 1) === 0) {
                if (c === BC_R)
                    resolved = level + 1;
                else if (c === BC_AN || c === BC_EN)
                    resolved = level + 2;
            }
            else if (c === BC_L || c === BC_EN || c === BC_AN) {
                resolved = level + 1;
            }
            this.levels[this.kept[seq[j]]] = resolved;
        }
    }
    // BD16 and N0.
    /** @frameLoop */
    resolveBrackets(length, sos, embedding) {
        const seq = this.sequence;
        const cls = this.seqClass;
        const opposite = embedding === BC_L ? BC_R : BC_L;
        for (let j = 0; j < length; j++)
            this.pairClose[j] = NO_MATCH;
        let depth = 0;
        for (let j = 0; j < length; j++) {
            if (cls[j] !== BC_ON)
                continue;
            const id = this.bracket[this.kept[seq[j]]];
            if (id > 0) {
                if (depth >= BRACKET_STACK_SIZE) {
                    for (let x = 0; x < length; x++)
                        this.pairClose[x] = NO_MATCH;
                    break;
                }
                this.bracketId[depth] = id;
                this.bracketPos[depth] = j;
                depth++;
            }
            else if (id < 0) {
                for (let s = depth - 1; s >= 0; s--) {
                    if (this.bracketId[s] === -id) {
                        this.pairClose[this.bracketPos[s]] = j;
                        depth = s;
                        break;
                    }
                }
            }
        }
        for (let open = 0; open < length; open++) {
            const close = this.pairClose[open];
            if (close < 0)
                continue;
            let foundEmbedding = false;
            let foundOpposite = false;
            for (let x = open + 1; x < close; x++) {
                const c = cls[x];
                if (c === embedding) {
                    foundEmbedding = true;
                    break;
                }
                if (c === opposite)
                    foundOpposite = true;
                else if (c === BC_EN || c === BC_AN) {
                    // EN and AN count as R inside brackets.
                    if (embedding === BC_L)
                        foundOpposite = true;
                    else {
                        foundEmbedding = true;
                        break;
                    }
                }
            }
            let resolved = -1;
            if (foundEmbedding) {
                resolved = embedding;
            }
            else if (foundOpposite) {
                let context = sos;
                for (let x = open - 1; x >= 0; x--) {
                    const c = cls[x];
                    if (c === BC_L || c === BC_R) {
                        context = c;
                        break;
                    }
                    if (c === BC_EN || c === BC_AN) {
                        context = BC_R;
                        break;
                    }
                }
                resolved = context === opposite ? opposite : embedding;
            }
            if (resolved < 0)
                continue;
            cls[open] = resolved;
            cls[close] = resolved;
            // Characters that were NSM before W1 follow the bracket.
            for (let x = open + 1; x < length && this.seqOriginal[x] === BC_NSM; x++) {
                cls[x] = resolved;
            }
            for (let x = close + 1; x < length && this.seqOriginal[x] === BC_NSM; x++) {
                cls[x] = resolved;
            }
        }
    }
}
function grow8(old, size, used) {
    const out = new Uint8Array(size);
    out.set(old.subarray(0, used));
    return out;
}
function grow32(old, size, used) {
    const out = new Int32Array(size);
    out.set(old.subarray(0, used));
    return out;
}
