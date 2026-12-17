// Hebrew shaper. Ported from HarfRust harfrust/src/ot/shaper/hebrew.rs (e55117d), after HarfBuzz
// hb-ot-shaper-hebrew.cc.
import { tag } from '../../tag.js';
import { compose as composeUnicode } from '../../unicode/unicode.js';
import { modifiedCcc } from '../buffer.js';
import { NORMALIZATION_AUTO, ZERO_WIDTH_MARKS_BY_GDEF_LATE } from './shaper.js';
// Modified combining classes.
const CCC_SHEVA = 22;
const CCC_HIRIQ = 23;
const CCC_PATAH = 20;
const CCC_QAMATS = 21;
const CCC_METEG = 25;
const CCC_BELOW = 220;
// Presentation forms with dagesh for U+05D0 to U+05EA; 0 where none is encoded.
// biome-ignore format: one letter per entry
const DAGESH_FORMS = [
    0xfb30, 0xfb31, 0xfb32, 0xfb33, 0xfb34, 0xfb35, 0xfb36, 0x0000, 0xfb38, 0xfb39,
    0xfb3a, 0xfb3b, 0xfb3c, 0x0000, 0xfb3e, 0x0000, 0xfb40, 0xfb41, 0x0000, 0xfb43,
    0xfb44, 0x0000, 0xfb46, 0xfb47, 0xfb48, 0xfb49, 0xfb4a,
];
/** Puts meteg or a below mark before sheva or hiriq when they follow patah or qamats. */
function reorderMarks(_plan, b, start, end) {
    for (let i = start + 2; i < end; i++) {
        const c0 = modifiedCcc(b.var2[i - 2]);
        const c1 = modifiedCcc(b.var2[i - 1]);
        const c2 = modifiedCcc(b.var2[i]);
        if ((c0 === CCC_PATAH || c0 === CCC_QAMATS) &&
            (c1 === CCC_SHEVA || c1 === CCC_HIRIQ) &&
            (c2 === CCC_METEG || c2 === CCC_BELOW)) {
            b.mergeClusters(i - 1, i + 1);
            b.swap(i - 1, i);
            return;
        }
    }
}
// Presentation forms left out of normalization, for old fonts without GPOS mark positioning.
function compose(plan, _font, a, b) {
    const composed = composeUnicode(a, b);
    if (composed !== 0 || plan.hasGposMark)
        return composed;
    switch (b) {
        case 0x05b4: // hiriq
            return a === 0x05d9 ? 0xfb1d : 0;
        case 0x05b7: // patah
            if (a === 0x05d9)
                return 0xfb1f;
            return a === 0x05d0 ? 0xfb2e : 0;
        case 0x05b8: // qamats
            return a === 0x05d0 ? 0xfb2f : 0;
        case 0x05b9: // holam
            return a === 0x05d5 ? 0xfb4b : 0;
        case 0x05bc: // dagesh
            if (a >= 0x05d0 && a <= 0x05ea)
                return DAGESH_FORMS[a - 0x05d0];
            if (a === 0xfb2a)
                return 0xfb2c;
            return a === 0xfb2b ? 0xfb2d : 0;
        case 0x05bf: // rafe
            if (a === 0x05d1)
                return 0xfb4c;
            if (a === 0x05db)
                return 0xfb4d;
            return a === 0x05e4 ? 0xfb4e : 0;
        case 0x05c1: // shin dot
            if (a === 0x05e9)
                return 0xfb2a;
            return a === 0xfb49 ? 0xfb2c : 0;
        case 0x05c2: // sin dot
            if (a === 0x05e9)
                return 0xfb2b;
            return a === 0xfb49 ? 0xfb2d : 0;
        default:
            return 0;
    }
}
export const HEBREW_SHAPER = {
    normalizationPreference: NORMALIZATION_AUTO,
    compose,
    gposTag: tag('hebr'),
    reorderMarks,
    zeroWidthMarks: ZERO_WIDTH_MARKS_BY_GDEF_LATE,
    fallbackPosition: true,
};
