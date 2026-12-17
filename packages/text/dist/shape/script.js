// Script properties for shaping: OpenType script tags and native direction. Ported from HarfRust
// harfrust/src/tag.rs and direction.rs (e55117d), after HarfBuzz hb-ot-tag.cc and hb-common.cc.
// Scripts are ISO 15924 tags ('Latn') as uint32, 0 for none.
import { tag } from '../tag.js';
import { DIRECTION_INVALID, DIRECTION_LTR, DIRECTION_RTL } from './buffer.js';
// Scripts with a second generation of OpenType shaping tags.
const NEW_TAGS = new Map([
    ['Beng', 'bng2'],
    ['Deva', 'dev2'],
    ['Gujr', 'gjr2'],
    ['Guru', 'gur2'],
    ['Knda', 'knd2'],
    ['Mlym', 'mlm2'],
    ['Orya', 'ory2'],
    ['Taml', 'tml2'],
    ['Telu', 'tel2'],
    ['Mymr', 'mym2'],
].map(([script, ot]) => [tag(script), tag(ot)]));
// Scripts whose OpenType tag is not the ISO tag in lower case.
const OLD_TAGS = new Map([
    ['Zmth', 'math'],
    ['Hira', 'kana'],
    ['Laoo', 'lao '],
    ['Yiii', 'yi  '],
    ['Nkoo', 'nko '],
    ['Vaii', 'vai '],
].map(([script, ot]) => [tag(script), tag(ot)]));
const TAG_MYM2 = tag('mym2');
/** OpenType script tags to try for a script, most specific first. */
export function scriptTags(script) {
    if (script === 0)
        return [];
    const out = [];
    const modern = NEW_TAGS.get(script);
    if (modern !== undefined) {
        // Myanmar has no third generation tag.
        if (modern !== TAG_MYM2)
            out.push(((modern & 0xffffff00) | 0x33) >>> 0);
        out.push(modern);
    }
    out.push(OLD_TAGS.get(script) ?? (script | 0x20000000) >>> 0);
    return out;
}
const RTL_SCRIPTS = new Set(('Arab Hebr Syrc Thaa Cprt Khar Phnx Nkoo Lydi Avst Armi Phli Prti Sarb Orkh Samr Mand ' +
    'Merc Mero Mani Mend Nbat Narb Palm Phlp Hatr Adlm Rohg Sogo Sogd Elym Chrs Yezi Ougr ' +
    'Gara Sidt')
    .split(' ')
    .map(tag));
// Written in either direction.
const BIDIRECTIONAL_SCRIPTS = new Set('Hung Ital Runr Tfng'.split(' ').map(tag));
/** Horizontal direction a script is written in; invalid when it has none of its own. */
export function scriptDirection(script) {
    if (RTL_SCRIPTS.has(script))
        return DIRECTION_RTL;
    if (BIDIRECTIONAL_SCRIPTS.has(script))
        return DIRECTION_INVALID;
    return DIRECTION_LTR;
}
const INDIC_SCRIPTS = new Set('Beng Deva Gujr Guru Knda Mlym Orya Taml Telu'.split(' ').map(tag));
const USE_SCRIPTS = new Set(('Tibt Mong Sinh Buhd Hano Tglg Tagb Limb Tale Bugi Khar Sylo Tfng Bali Nkoo Phag Cham ' +
    'Kali Lepc Rjng Saur Sund Egyp Java Kthi Mtei Lana Tavt Batk Brah Mand Cakm Plrd Shrd ' +
    'Takr Dupl Gran Khoj Sind Mahj Mani Modi Hmng Phlp Sidd Tirh Ahom Mult Adlm Bhks Marc ' +
    'Newa Gonm Soyo Zanb Dogr Gong Rohg Maka Medf Sogo Sogd Elym Nand Hmnp Wcho Chrs Diak ' +
    'Kits Yezi Cpmn Ougr Tnsa Toto Vith Kawi Nagm Gara Gukh Krai Onao Sunu Todr Tutg Berf ' +
    'Sidt Tayo Tols Jurc Pcun Seal')
    .split(' ')
    .map(tag));
const TAG_ARAB = tag('Arab');
const TAG_SYRC = tag('Syrc');
const TAG_THAI = tag('Thai');
const TAG_LAOO = tag('Laoo');
const TAG_HANG = tag('Hang');
const TAG_HEBR = tag('Hebr');
const TAG_KHMR = tag('Khmr');
const TAG_MYMR = tag('Mymr');
const TAG_QAAG = tag('Qaag');
const TAG_DFLT = tag('DFLT');
const TAG_LATN = tag('latn');
const TAG_MYMR_OLD = tag('mymr');
/**
 * The shaper HarfBuzz picks for a script (hb_ot_shaper_categorize). `gsubScript` is the script
 * tag chosen in GSUB, 0 for none.
 */
export function shaperKind(script, horizontal, gsubScript) {
    const fallbackTag = gsubScript === TAG_DFLT || gsubScript === TAG_LATN;
    if (script === TAG_ARAB || script === TAG_SYRC)
        return (gsubScript !== TAG_DFLT || script === TAG_ARAB) && horizontal ? 'arabic' : 'default';
    if (script === TAG_THAI || script === TAG_LAOO)
        return 'thai';
    if (script === TAG_HANG)
        return 'hangul';
    if (script === TAG_HEBR)
        return 'hebrew';
    if (INDIC_SCRIPTS.has(script)) {
        if (fallbackTag)
            return 'default';
        // The third generation tags ('dev3') select the universal shaper.
        return (gsubScript & 0xff) === 0x33 ? 'use' : 'indic';
    }
    if (script === TAG_KHMR)
        return 'khmer';
    if (script === TAG_MYMR)
        return fallbackTag || gsubScript === TAG_MYMR_OLD ? 'default' : 'myanmar';
    if (script === TAG_QAAG)
        return 'myanmar-zawgyi';
    if (USE_SCRIPTS.has(script))
        return fallbackTag ? 'default' : 'use';
    return 'default';
}
