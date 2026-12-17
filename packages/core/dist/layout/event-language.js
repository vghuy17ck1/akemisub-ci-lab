import { languageId } from '../fonts/font-language.js';
const JA = 1;
const ZH = 2;
const KO = 3;
// `detect` skips everything below U+1100, so text without a code unit above it has no language
export const MAY_HAVE_LANGUAGE = /[ᄀ-￿]/;
/**
 * One language id per event, 0 for events without CJK text or without a language. An explicit
 * language, then the script's `Language:` header, decide for every event with CJK text. Without
 * either, each event is detected from its text.
 */
export function eventLanguages(track, explicit) {
    const count = track.events.count;
    const out = new Uint8Array(count);
    const fixed = fixedLanguage(track, explicit);
    let hanOnly = 0;
    let kana = 0;
    for (let e = 0; e < count; e++) {
        const text = track.strings.get(track.events.textId[e]);
        if (!MAY_HAVE_LANGUAGE.test(text))
            continue;
        const found = detect(text);
        if (found === 0)
            continue;
        out[e] = fixed ?? found;
        if (fixed === undefined) {
            if (found === ZH)
                hanOnly++;
            else if (found === JA)
                kana++;
        }
    }
    // Han-only events follow the track: more Japanese events than Han-only ones make them Japanese.
    if (fixed === undefined && kana > hanOnly) {
        for (let e = 0; e < count; e++)
            if (out[e] === ZH)
                out[e] = JA;
    }
    return out;
}
// An explicit value counts even when it is not ja, zh or ko, so it can turn detection off.
function fixedLanguage(track, explicit) {
    if (explicit !== undefined)
        return languageId(explicit);
    const header = languageId(track.info.language);
    return header === 0 ? undefined : header;
}
// Kana means Japanese, Hangul Korean, Han alone Chinese. Override blocks are skipped.
export function detect(text) {
    let han = false;
    let depth = 0;
    for (let i = 0; i < text.length; i++) {
        const c = text.codePointAt(i);
        if (c > 0xffff)
            i++;
        if (c === 0x7b)
            depth++;
        else if (c === 0x7d)
            depth = depth > 0 ? depth - 1 : 0;
        if (depth > 0 || c < 0x1100)
            continue;
        if (isKana(c))
            return JA;
        if (isHangul(c))
            return KO;
        if (isHan(c))
            han = true;
    }
    return han ? ZH : 0;
}
// The prolonged sound mark U+30FC and the middle dot U+30FB are left out, Chinese uses them too.
function isKana(c) {
    return ((c >= 0x3041 && c <= 0x3096) ||
        (c >= 0x309d && c <= 0x309f) ||
        (c >= 0x30a1 && c <= 0x30fa) ||
        (c >= 0x30fd && c <= 0x30ff) ||
        (c >= 0x31f0 && c <= 0x31ff) ||
        (c >= 0xff66 && c <= 0xff9d));
}
function isHangul(c) {
    return ((c >= 0x1100 && c <= 0x11ff) ||
        (c >= 0x3130 && c <= 0x318f) ||
        (c >= 0xa960 && c <= 0xa97f) ||
        (c >= 0xac00 && c <= 0xd7ff) ||
        (c >= 0xffa0 && c <= 0xffdc));
}
function isHan(c) {
    return ((c >= 0x2e80 && c <= 0x2fdf) ||
        (c >= 0x3400 && c <= 0x4dbf) ||
        (c >= 0x4e00 && c <= 0x9fff) ||
        (c >= 0xf900 && c <= 0xfaff) ||
        (c >= 0x20000 && c <= 0x323af));
}
