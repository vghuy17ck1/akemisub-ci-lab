// Per-run decisions libass makes around HarfBuzz, ported from libass/ass_shaper.c.
import { FEATURE_GLOBAL_END } from '../shape/plan.js';
import { tag } from '../tag.js';
import { scriptOf } from '../unicode/unicode.js';
const SCRIPT_COMMON = tag('Zyyy');
const SCRIPT_INHERITED = tag('Zinh');
const SCRIPT_UNKNOWN = tag('Zzzz');
/**
 * Script of each code point; Common and Inherited ones take the script before them, or after
 * them at the start of the text (ass_shaper_determine_script).
 */
export function determineScripts(text, length, out) {
    let last = SCRIPT_UNKNOWN;
    let backwards = false;
    for (let i = 0; i < length; i++) {
        let script = scriptOf(text[i]);
        if (script === SCRIPT_COMMON || script === SCRIPT_INHERITED) {
            if (last !== SCRIPT_UNKNOWN)
                script = last;
            else
                backwards = true;
        }
        else
            last = script;
        out[i] = script;
    }
    if (!backwards)
        return;
    last = SCRIPT_UNKNOWN;
    for (let i = length - 1; i >= 0; i--) {
        const script = out[i];
        if (script === SCRIPT_COMMON || script === SCRIPT_INHERITED) {
            if (last !== SCRIPT_UNKNOWN)
                out[i] = last;
        }
        else
            last = script;
    }
}
/**
 * Code points HarfBuzz replaces with an invisible zero-width glyph; libass skips them
 * (is_harfbuzz_ignorable, ass_shaper_skip_characters).
 */
export function isHarfbuzzIgnorable(cp) {
    switch (cp >> 8) {
        case 0x00:
            return cp === 0x00ad;
        case 0x03:
            return cp === 0x034f;
        case 0x06:
            return cp === 0x061c;
        case 0x17:
            return cp >= 0x17b4 && cp <= 0x17b5;
        case 0x18:
            return cp >= 0x180b && cp <= 0x180e;
        case 0x20:
            return ((cp >= 0x200b && cp <= 0x200f) ||
                (cp >= 0x202a && cp <= 0x202e) ||
                (cp >= 0x2060 && cp <= 0x206f));
        case 0xfe:
            return (cp >= 0xfe00 && cp <= 0xfe0f) || cp === 0xfeff;
        case 0xff:
            return cp >= 0xfff0 && cp <= 0xfff8;
        case 0x1d1:
            return cp >= 0x1d173 && cp <= 0x1d17a;
        default:
            return cp >= 0xe0000 && cp <= 0xe0fff;
    }
}
/** ZWNJ and ZWJ, passed as context to the neighbouring run (is_shaping_control). */
export function isShapingControl(cp) {
    return cp === 0x200c || cp === 0x200d;
}
// libass script_to_language, after Pango.
const SCRIPT_LANGUAGES = new Map([
    [tag('Arab'), 'ar'],
    [tag('Armn'), 'hy'],
    [tag('Beng'), 'bn'],
    [tag('Cans'), 'iu'],
    [tag('Cher'), 'chr'],
    [tag('Copt'), 'cop'],
    [tag('Cyrl'), 'ru'],
    [tag('Deva'), 'hi'],
    [tag('Geor'), 'ka'],
    [tag('Grek'), 'el'],
    [tag('Gujr'), 'gu'],
    [tag('Guru'), 'pa'],
    [tag('Hang'), 'ko'],
    [tag('Hebr'), 'he'],
    [tag('Hira'), 'ja'],
    [tag('Knda'), 'kn'],
    [tag('Kana'), 'ja'],
    [tag('Laoo'), 'lo'],
    [tag('Latn'), 'en'],
    [tag('Mlym'), 'ml'],
    [tag('Mong'), 'mn'],
    [tag('Orya'), 'or'],
    [tag('Syrc'), 'syr'],
    [tag('Taml'), 'ta'],
    [tag('Telu'), 'te'],
    [tag('Thai'), 'th'],
    [tag('Tibt'), 'bo'],
    [tag('Ethi'), 'am'],
    [tag('Khmr'), 'km'],
    [tag('Mymr'), 'my'],
    [tag('Sinh'), 'si'],
    [tag('Thaa'), 'dv'],
    [tag('Buhd'), 'bku'],
    [tag('Hano'), 'hnn'],
    [tag('Tglg'), 'tl'],
    [tag('Tagb'), 'tbw'],
    [tag('Ugar'), 'uga'],
    [tag('Bugi'), 'bug'],
    [tag('Xpeo'), 'peo'],
    [tag('Sylo'), 'syl'],
    [tag('Nkoo'), 'nko'],
]);
/**
 * Language libass shapes a run with when the track sets none (hb_shaper_get_run_language).
 * For other scripts libass uses HarfBuzz's default language, the C locale's "c" in the native
 * references, which maps to no OpenType tag; '' does the same.
 */
export function scriptLanguage(script) {
    return SCRIPT_LANGUAGES.get(script) ?? '';
}
function feature(name, value) {
    return { tag: tag(name), value, start: 0, end: FEATURE_GLOBAL_END };
}
const VERT_OFF = feature('vert', 0);
const VERT_ON = feature('vert', 1);
const VKNA_OFF = feature('vkna', 0);
const VKNA_ON = feature('vkna', 1);
const KERN_OFF = feature('kern', 0);
const KERN_ON = feature('kern', 1);
const LIGA_OFF = feature('liga', 0);
const LIGA_ON = feature('liga', 1);
const CLIG_OFF = feature('clig', 0);
const CLIG_ON = feature('clig', 1);
// Index: vertical * 4 + hspacing * 2 + kerning.
const FEATURE_SETS = [
    [VERT_OFF, VKNA_OFF, KERN_OFF, LIGA_ON, CLIG_ON],
    [VERT_OFF, VKNA_OFF, KERN_ON, LIGA_ON, CLIG_ON],
    [VERT_OFF, VKNA_OFF, KERN_OFF, LIGA_OFF, CLIG_OFF],
    [VERT_OFF, VKNA_OFF, KERN_ON, LIGA_OFF, CLIG_OFF],
    [VERT_ON, VKNA_ON, KERN_OFF, LIGA_ON, CLIG_ON],
    [VERT_ON, VKNA_ON, KERN_ON, LIGA_ON, CLIG_ON],
    [VERT_ON, VKNA_ON, KERN_OFF, LIGA_OFF, CLIG_OFF],
    [VERT_ON, VKNA_ON, KERN_ON, LIGA_OFF, CLIG_OFF],
];
/**
 * The features libass passes to every run (init_features, set_run_features): `vert` and `vkna`
 * for @ fonts, `kern` from the Kerning header, `liga` and `clig` off when spacing is not zero.
 */
export function assFeatures(vertical, hspacing, kerning) {
    return FEATURE_SETS[(vertical ? 4 : 0) + (hspacing ? 2 : 0) + (kerning ? 1 : 0)];
}
