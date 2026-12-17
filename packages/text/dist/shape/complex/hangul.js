// Hangul shaper: composes jamo into syllables the font has, otherwise decomposes and applies the
// jamo features. Ported from HarfRust harfrust/src/ot/shaper/hangul.rs (e55117d), after HarfBuzz
// hb-ot-shaper-hangul.cc.
import { tag } from '../../tag.js';
import { BUFFER_DO_NOT_INSERT_DOTTED_CIRCLE } from '../buffer.js';
import { F_NONE } from '../map.js';
import { NORMALIZATION_NONE, ZERO_WIDTH_MARKS_NONE, } from './shaper.js';
// Jamo feature per glyph, kept in the shaper's auxiliary byte (bits 24-31 of var2).
const LJMO = 1;
const VJMO = 2;
const TJMO = 3;
const TAG_LJMO = tag('ljmo');
const TAG_VJMO = tag('vjmo');
const TAG_TJMO = tag('tjmo');
const TAG_CALT = tag('calt');
const L_BASE = 0x1100;
const V_BASE = 0x1161;
const T_BASE = 0x11a7;
const L_COUNT = 19;
const V_COUNT = 21;
const T_COUNT = 28;
const N_COUNT = V_COUNT * T_COUNT;
const S_COUNT = L_COUNT * N_COUNT;
const S_BASE = 0xac00;
class HangulPlan {
    /** Mask per jamo feature, index 0 for none. */
    masks;
    caltMask;
    constructor(map) {
        this.masks = Uint32Array.of(0, map.oneMask(TAG_LJMO), map.oneMask(TAG_VJMO), map.oneMask(TAG_TJMO));
        this.caltMask = map.oneMask(TAG_CALT);
    }
}
function isCombiningL(u) {
    return u >= L_BASE && u < L_BASE + L_COUNT;
}
function isCombiningV(u) {
    return u >= V_BASE && u < V_BASE + V_COUNT;
}
function isCombiningT(u) {
    return u > T_BASE && u < T_BASE + T_COUNT;
}
function isCombinedS(u) {
    return u >= S_BASE && u < S_BASE + S_COUNT;
}
function isL(u) {
    return (u >= 0x1100 && u <= 0x115f) || (u >= 0xa960 && u <= 0xa97c);
}
function isV(u) {
    return (u >= 0x1160 && u <= 0x11a7) || (u >= 0xd7b0 && u <= 0xd7c6);
}
function isT(u) {
    return (u >= 0x11a8 && u <= 0x11ff) || (u >= 0xd7cb && u <= 0xd7fb);
}
function isZeroWidthChar(font, u) {
    const glyph = font.funcs.nominalGlyph(u);
    return glyph !== 0 && font.funcs.hAdvance(glyph) === 0;
}
function hasGlyph(font, u) {
    return font.funcs.nominalGlyph(u) !== 0;
}
function setFeature(v2, i, feature) {
    v2[i] = (v2[i] & 0x00ffffff) | (feature << 24);
}
const chars = new Uint32Array(3);
// Composes a syllable when the font has it, else decomposes it and marks the jamo features.
// A tone mark after a syllable moves in front of it unless it has zero width.
function preprocessText(_plan, font, b) {
    for (let i = 0; i < b.len; i++)
        setFeature(b.var2, i, 0);
    b.clearOutput();
    // The last syllable seen, valid when start < end.
    let start = 0;
    let end = 0;
    b.idx = 0;
    while (b.idx < b.len && b.successful) {
        const u = b.glyph[b.idx];
        if (u === 0x302e || u === 0x302f) {
            if (start < end && end === b.outLen) {
                b.unsafeToBreakFromOutbuffer(start, b.idx);
                b.nextGlyph();
                if (!isZeroWidthChar(font, u)) {
                    b.mergeOutClusters(start, end + 1);
                    for (let k = end; k > start; k--)
                        b.swapOut(k, k - 1);
                }
            }
            else if ((b.flags & BUFFER_DO_NOT_INSERT_DOTTED_CIRCLE) === 0 && hasGlyph(font, 0x25cc)) {
                if (isZeroWidthChar(font, u)) {
                    chars[0] = 0x25cc;
                    chars[1] = u;
                }
                else {
                    chars[0] = u;
                    chars[1] = 0x25cc;
                }
                b.replaceGlyphs(1, 2, chars);
            }
            else {
                b.nextGlyph();
            }
            start = b.outLen;
            end = b.outLen;
            continue;
        }
        start = b.outLen;
        if (isL(u) && b.idx + 1 < b.len) {
            const l = u;
            const v = b.glyph[b.idx + 1];
            if (isV(v)) {
                let t = 0;
                let tindex = 0;
                if (b.idx + 2 < b.len) {
                    t = b.glyph[b.idx + 2];
                    if (isT(t))
                        tindex = t - T_BASE;
                    else
                        t = 0;
                }
                b.unsafeToBreak(b.idx, b.idx + (t !== 0 ? 3 : 2));
                if (isCombiningL(l) && isCombiningV(v) && (t === 0 || isCombiningT(t))) {
                    const s = S_BASE + (l - L_BASE) * N_COUNT + (v - V_BASE) * T_COUNT + tindex;
                    if (hasGlyph(font, s)) {
                        chars[0] = s;
                        b.replaceGlyphs(t !== 0 ? 3 : 2, 1, chars);
                        end = start + 1;
                        continue;
                    }
                }
                // Old Hangul, or the font lacks the precomposed syllable.
                setFeature(b.var2, b.idx, LJMO);
                b.nextGlyph();
                setFeature(b.var2, b.idx, VJMO);
                b.nextGlyph();
                if (t !== 0) {
                    setFeature(b.var2, b.idx, TJMO);
                    b.nextGlyph();
                    end = start + 3;
                }
                else {
                    end = start + 2;
                }
                b.mergeOutGraphemeClusters(start, end);
                continue;
            }
        }
        else if (isCombinedS(u)) {
            const s = u;
            const has = hasGlyph(font, s);
            const lindex = Math.floor((s - S_BASE) / N_COUNT);
            const nindex = (s - S_BASE) % N_COUNT;
            const vindex = Math.floor(nindex / T_COUNT);
            const tindex = nindex % T_COUNT;
            if (tindex === 0 && b.idx + 1 < b.len && isCombiningT(b.glyph[b.idx + 1])) {
                // <LV,T>: try to combine.
                const newS = s + b.glyph[b.idx + 1] - T_BASE;
                if (hasGlyph(font, newS)) {
                    chars[0] = newS;
                    b.replaceGlyphs(2, 1, chars);
                    end = start + 1;
                    continue;
                }
                b.unsafeToBreak(b.idx, b.idx + 2);
            }
            if (!has || (tindex === 0 && b.idx + 1 < b.len && isT(b.glyph[b.idx + 1]))) {
                chars[0] = L_BASE + lindex;
                chars[1] = V_BASE + vindex;
                chars[2] = T_BASE + tindex;
                if (hasGlyph(font, chars[0]) &&
                    hasGlyph(font, chars[1]) &&
                    (tindex === 0 || hasGlyph(font, chars[2]))) {
                    let sLen = tindex !== 0 ? 3 : 2;
                    b.replaceGlyphs(1, sLen, chars);
                    // An LV decomposed for a following non-combining T takes the T into the syllable.
                    if (has && tindex === 0) {
                        b.nextGlyph();
                        sLen++;
                    }
                    end = start + sLen;
                    setFeature(b.ovar2, start, LJMO);
                    setFeature(b.ovar2, start + 1, VJMO);
                    if (start + 2 < end)
                        setFeature(b.ovar2, start + 2, TJMO);
                    b.mergeOutGraphemeClusters(start, end);
                    continue;
                }
            }
            if (has) {
                end = start + 1;
                b.nextGlyph();
                continue;
            }
        }
        // No syllable: end <= start keeps tone marks from reordering.
        b.nextGlyph();
    }
    b.sync();
}
function setupMasks(plan, _font, b) {
    const data = plan.data;
    for (let i = 0; i < b.len; i++) {
        let mask = b.mask[i] | (data.masks[b.var2[i] >>> 24] ?? 0);
        const u = b.glyph[i];
        // Jamo are kept away from 'calt', which some CJK fonts use for all jamo lookups.
        if (isL(u) || isV(u) || isT(u))
            mask &= ~data.caltMask;
        b.mask[i] = mask >>> 0;
    }
}
export const HANGUL_SHAPER = {
    collectFeatures(planner) {
        planner.map.addFeature(TAG_LJMO, F_NONE, 1);
        planner.map.addFeature(TAG_VJMO, F_NONE, 1);
        planner.map.addFeature(TAG_TJMO, F_NONE, 1);
    },
    overrideFeatures(planner) {
        // A mask of its own, so setupMasks can clear it on jamo only.
        planner.map.addFeature(TAG_CALT, F_NONE, 1);
    },
    createData: (plan) => new HangulPlan(plan.map),
    preprocessText,
    normalizationPreference: NORMALIZATION_NONE,
    setupMasks,
    gposTag: 0,
    zeroWidthMarks: ZERO_WIDTH_MARKS_NONE,
    fallbackPosition: true,
};
