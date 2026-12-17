import { GC_NON_SPACING_MARK, GC_SPACE_SEPARATOR, SPACE_4_EM_18, SPACE_EM, SPACE_EM_16, SPACE_FIGURE, SPACE_NARROW, SPACE_PUNCTUATION, } from '../unicode/unicode.js';
import { DIRECTION_LTR, GPROPS_LIGATED, isDefaultIgnorableInfo, isForward, isHorizontal, isUnicodeMark, ligComp, ligId, ligNumComps, modifiedCcc, UPROPS_GC, UPROPS_HIDDEN, } from './buffer.js';
// Canonical combining classes that say where a mark sits.
const ATTACHED_BELOW_LEFT = 200;
const ATTACHED_BELOW = 202;
const ATTACHED_ABOVE = 214;
const ATTACHED_ABOVE_RIGHT = 216;
const BELOW_LEFT = 218;
const BELOW = 220;
const BELOW_RIGHT = 222;
const ABOVE_LEFT = 228;
const ABOVE = 230;
const ABOVE_RIGHT = 232;
const DOUBLE_BELOW = 233;
const DOUBLE_ABOVE = 234;
// Modified classes of Hebrew, Arabic, Thai, Lao and Tibetan marks mapped to a position.
const RECATEGORIZED = new Uint8Array(256);
for (let i = 0; i < 256; i++)
    RECATEGORIZED[i] = i;
for (const c of [22, 15, 16, 17, 23, 18, 19, 20, 21, 24, 25, 30, 33, 118, 129, 131])
    RECATEGORIZED[c] = BELOW;
for (const c of [26, 28, 29, 31, 32, 27, 34, 35, 36, 122, 132])
    RECATEGORIZED[c] = ABOVE;
RECATEGORIZED[13] = ATTACHED_ABOVE;
RECATEGORIZED[10] = ABOVE_RIGHT;
RECATEGORIZED[11] = ABOVE_LEFT;
RECATEGORIZED[14] = ABOVE_LEFT;
RECATEGORIZED[3] = BELOW_RIGHT;
RECATEGORIZED[107] = ABOVE_RIGHT;
function recategorizeCombiningClass(u, klass) {
    if (klass >= 200)
        return klass;
    // Thai and Lao need help: most of their marks have class 0.
    if ((u & ~0xff) === 0x0e00) {
        if (klass === 0) {
            switch (u) {
                case 0x0e31:
                case 0x0e34:
                case 0x0e35:
                case 0x0e36:
                case 0x0e37:
                case 0x0e47:
                case 0x0e4c:
                case 0x0e4d:
                case 0x0e4e:
                    klass = ABOVE_RIGHT;
                    break;
                case 0x0eb1:
                case 0x0eb4:
                case 0x0eb5:
                case 0x0eb6:
                case 0x0eb7:
                case 0x0ebb:
                case 0x0ecc:
                case 0x0ecd:
                    klass = ABOVE;
                    break;
                case 0x0ebc:
                    klass = BELOW;
                    break;
            }
        }
        else if (u === 0x0e3a) {
            klass = BELOW_RIGHT;
        }
    }
    return RECATEGORIZED[klass];
}
/** Rewrites mark classes into positions for `positionMarks`. */
export function recategorizeMarks(b) {
    for (let i = 0; i < b.len; i++) {
        const v2 = b.var2[i];
        if ((v2 & UPROPS_GC) !== GC_NON_SPACING_MARK)
            continue;
        b.setModifiedCcc(i, recategorizeCombiningClass(b.glyph[i], modifiedCcc(v2)));
    }
}
function zeroMarkAdvances(b, start, end, adjustOffsets) {
    for (let i = start; i < end; i++) {
        if ((b.var2[i] & UPROPS_GC) !== GC_NON_SPACING_MARK)
            continue;
        if (adjustOffsets) {
            b.xOffset[i] = b.xOffset[i] - b.xAdvance[i];
            b.yOffset[i] = b.yOffset[i] - b.yAdvance[i];
        }
        b.xAdvance[i] = 0;
        b.yAdvance[i] = 0;
    }
}
// Boxes as x bearing, y bearing, width, height.
const markBox = new Int32Array(4);
const baseBox = new Int32Array(4);
const componentBox = new Int32Array(4);
const clusterBox = new Int32Array(4);
/** Places mark `i` against `box`, which grows to include it. */
function positionMark(font, b, i, box, klass, yGap) {
    if (!font.funcs.extents(b.glyph[i], markBox))
        return;
    const direction = b.direction;
    const markX = markBox[0];
    const markY = markBox[1];
    const markW = markBox[2];
    const markH = markBox[3];
    const boxX = box[0];
    const boxW = box[2];
    let x;
    if ((klass === DOUBLE_BELOW || klass === DOUBLE_ABOVE) && isHorizontal(direction)) {
        x = boxX + (isForward(direction) ? boxW : 0) - Math.trunc(markW / 2) - markX;
    }
    else if (klass === ATTACHED_BELOW_LEFT || klass === BELOW_LEFT || klass === ABOVE_LEFT) {
        x = boxX - markX;
    }
    else if (klass === ATTACHED_ABOVE_RIGHT || klass === BELOW_RIGHT || klass === ABOVE_RIGHT) {
        x = boxX + boxW - markW - markX;
    }
    else {
        x = boxX + Math.trunc((boxW - markW) / 2) - markX;
    }
    let y = 0;
    const attached = klass === ATTACHED_BELOW_LEFT ||
        klass === ATTACHED_BELOW ||
        klass === ATTACHED_ABOVE ||
        klass === ATTACHED_ABOVE_RIGHT;
    switch (klass) {
        case DOUBLE_BELOW:
        case BELOW_LEFT:
        case BELOW:
        case BELOW_RIGHT:
        case ATTACHED_BELOW_LEFT:
        case ATTACHED_BELOW: {
            // Add a gap, then stack the mark under the box.
            if (!attached)
                box[3] = box[3] - yGap;
            y = box[1] + box[3] - markY;
            // Never shift up a "below" mark.
            if (yGap > 0 === y > 0) {
                box[3] = box[3] - y;
                y = 0;
            }
            box[3] = box[3] + markH;
            break;
        }
        case DOUBLE_ABOVE:
        case ABOVE_LEFT:
        case ABOVE:
        case ABOVE_RIGHT:
        case ATTACHED_ABOVE:
        case ATTACHED_ABOVE_RIGHT: {
            if (!attached) {
                box[1] = box[1] + yGap;
                box[3] = box[3] - yGap;
            }
            y = box[1] - (markY + markH);
            // Do not shift down an "above" mark too much.
            if (yGap > 0 !== y > 0) {
                const correction = -Math.trunc(y / 2);
                box[1] = box[1] + correction;
                box[3] = box[3] - correction;
                y += correction;
            }
            box[1] = box[1] - markH;
            box[3] = box[3] + markH;
            break;
        }
    }
    b.xOffset[i] = x;
    b.yOffset[i] = y;
}
function positionAroundBase(font, b, horizontalDir, base, end, adjustOffsets) {
    b.unsafeToBreak(base, end);
    const baseGlyph = b.glyph[base];
    if (!font.funcs.extents(baseGlyph, baseBox)) {
        // Without a box for the base, only zero the mark advances.
        zeroMarkAdvances(b, base + 1, end, adjustOffsets);
        return;
    }
    baseBox[1] = baseBox[1] + b.yOffset[base];
    // The advance is used as the width: marks then centre the same way for every base.
    baseBox[0] = 0;
    baseBox[2] = font.funcs.hAdvance(baseGlyph);
    const baseV1 = b.var1[base];
    const id = ligId(baseV1);
    const numComps = ligNumComps(baseV1);
    const forward = isForward(b.direction);
    let xOffset = 0;
    let yOffset = 0;
    if (forward) {
        xOffset = -b.xAdvance[base];
        yOffset = -b.yAdvance[base];
    }
    const yGap = font.emScaleY(Math.trunc(font.upem / 16));
    let lastComp = -1;
    let lastClass = 255;
    componentBox.set(baseBox);
    clusterBox.set(baseBox);
    for (let i = base + 1; i < end; i++) {
        const klass = modifiedCcc(b.var2[i]);
        if (klass === 0) {
            if (forward) {
                xOffset -= b.xAdvance[i];
                yOffset -= b.yAdvance[i];
            }
            else {
                xOffset += b.xAdvance[i];
                yOffset += b.yAdvance[i];
            }
            continue;
        }
        if (numComps > 1) {
            const v1 = b.var1[i];
            let comp = ligComp(v1) - 1;
            // Marks that belong to no component go to the last one.
            if (id === 0 || id !== ligId(v1) || comp >= numComps)
                comp = numComps - 1;
            if (lastComp !== comp) {
                lastComp = comp;
                lastClass = 255;
                componentBox.set(baseBox);
                const visual = horizontalDir === DIRECTION_LTR ? comp : numComps - 1 - comp;
                const width = componentBox[2];
                componentBox[0] = componentBox[0] + Math.trunc((visual * width) / numComps);
                componentBox[2] = Math.trunc(width / numComps);
            }
        }
        if (lastClass !== klass) {
            lastClass = klass;
            clusterBox.set(componentBox);
        }
        positionMark(font, b, i, clusterBox, klass, yGap);
        b.xAdvance[i] = 0;
        b.yAdvance[i] = 0;
        b.xOffset[i] = b.xOffset[i] + xOffset;
        b.yOffset[i] = b.yOffset[i] + yOffset;
    }
}
function attaches(v1, v2) {
    return (v2 & UPROPS_HIDDEN) !== 0 || isDefaultIgnorableInfo(v1, v2) || isUnicodeMark(v2);
}
function positionCluster(font, b, horizontalDir, start, end, adjustOffsets) {
    if (end - start < 2)
        return;
    // Find each base and the marks that follow it.
    for (let i = start; i < end; i++) {
        if (isUnicodeMark(b.var2[i]))
            continue;
        let j = i + 1;
        while (j < end && attaches(b.var1[j], b.var2[j]))
            j++;
        positionAroundBase(font, b, horizontalDir, i, j, adjustOffsets);
        i = j - 1;
    }
}
/**
 * Places marks from glyph boxes. `horizontalDir` is the direction ligature components run in.
 */
export function positionMarks(font, b, horizontalDir, adjustOffsets) {
    let start = 0;
    const len = b.len;
    for (let i = 1; i < len; i++) {
        if (attaches(b.var1[i], b.var2[i]))
            continue;
        positionCluster(font, b, horizontalDir, start, i, adjustOffsets);
        start = i;
    }
    positionCluster(font, b, horizontalDir, start, len, adjustOffsets);
}
/** Gives the Unicode fixed-width spaces their widths when the font lacks them. */
export function fallbackSpaces(font, b) {
    const funcs = font.funcs;
    const horizontal = isHorizontal(b.direction);
    for (let i = 0; i < b.len; i++) {
        const v2 = b.var2[i];
        if ((v2 & UPROPS_GC) !== GC_SPACE_SEPARATOR)
            continue;
        if (b.var1[i] & GPROPS_LIGATED)
            continue;
        const type = (v2 >>> 8) & 0xff;
        if ((type >= SPACE_EM && type <= SPACE_EM_16) || type === SPACE_4_EM_18) {
            const length = type === SPACE_4_EM_18
                ? Math.trunc((font.upem * 4) / 18)
                : Math.trunc((font.upem + (type >> 1)) / type);
            if (horizontal)
                b.xAdvance[i] = font.emScaleX(length);
            else
                b.yAdvance[i] = -font.emScaleY(length);
        }
        else if (type === SPACE_FIGURE) {
            for (let u = 0x30; u <= 0x39; u++) {
                const glyph = funcs.nominalGlyph(u);
                if (glyph === 0)
                    continue;
                if (horizontal)
                    b.xAdvance[i] = funcs.hAdvance(glyph);
                else
                    b.yAdvance[i] = funcs.vAdvance(glyph);
                break;
            }
        }
        else if (type === SPACE_PUNCTUATION) {
            const glyph = funcs.nominalGlyph(0x2e) || funcs.nominalGlyph(0x2c);
            if (glyph !== 0) {
                if (horizontal)
                    b.xAdvance[i] = funcs.hAdvance(glyph);
                else
                    b.yAdvance[i] = funcs.vAdvance(glyph);
            }
        }
        else if (type === SPACE_NARROW) {
            // Half a space is close enough for a narrow no-break space.
            if (horizontal)
                b.xAdvance[i] = Math.trunc(b.xAdvance[i] / 2);
            else
                b.yAdvance[i] = Math.trunc(b.yAdvance[i] / 2);
        }
    }
}
