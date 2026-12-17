// OpenType script and language system tags for a script and a BCP 47 language. Ported from
// HarfRust harfrust/src/tag.rs (e55117d), after HarfBuzz hb-ot-tag.cc.
import { tag } from '../tag.js';
import { COMPLEX_LANGUAGES, OPEN_TYPE_LANGUAGES } from './language-tags.js';
import { scriptTags } from './script.js';
const MAX_TAGS = 3;
const TAG_DFLT_SCRIPT = tag('DFLT');
/** Lower case with '_' as '-', as hb_language_from_string stores languages. */
export function normalizeLanguage(language) {
    return language.toLowerCase().replaceAll('_', '-');
}
/**
 * Script tags and language system tags to try, most preferred first (Script::tags_for_language).
 * `language` must be normalized; '' for none.
 */
export function otTags(script, language) {
    const scripts = [];
    const languages = [];
    let needsScript = true;
    if (language !== '') {
        let privateUse = '';
        let prefix = '';
        if (language.startsWith('x-'))
            privateUse = language;
        else {
            let i = 1;
            for (; i < language.length; i++) {
                if (language[i - 1] === '-' && language[i + 1] === '-') {
                    if (language[i] === 'x') {
                        privateUse = language.slice(i);
                        if (prefix === '')
                            prefix = language.slice(0, i - 1);
                        break;
                    }
                    prefix = language.slice(0, i - 1);
                }
            }
            if (prefix === '')
                prefix = language.slice(0, i);
        }
        needsScript = !parsePrivateUse(privateUse, '-hbsc', false, scripts);
        const needsLanguage = !parsePrivateUse(privateUse, '-hbot', true, languages);
        if (needsLanguage && prefix !== '')
            tagsFromLanguage(prefix, languages);
    }
    if (needsScript)
        scripts.push(...scriptTags(script));
    return { scripts, languages };
}
// An explicit tag in a private use subtag, such as x-hbot-414e5420 or x-hbsc-latn.
function parsePrivateUse(privateUse, marker, upper, out) {
    if (privateUse === '')
        return false;
    const at = privateUse.indexOf(marker);
    if (at < 0)
        return false;
    const rest = privateUse.slice(at + marker.length);
    let value;
    if (rest.startsWith('-')) {
        const hex = rest.slice(1, 9);
        if (!/^[0-9a-fA-F]{8}$/.test(hex))
            return false;
        value = Number.parseInt(hex, 16);
    }
    else {
        const name = /^[A-Za-z0-9]{1,4}/.exec(rest)?.[0];
        if (name === undefined)
            return false;
        value = tag((upper ? name.toUpperCase() : name.toLowerCase()).padEnd(4, ' '));
    }
    // A tag that differs from 'DFLT' only in case becomes the other case of 'DFLT'.
    if ((value & 0xdfdfdfdf) >>> 0 === TAG_DFLT_SCRIPT)
        value = (value ^ ~0xdfdfdfdf) >>> 0;
    out.push(value);
    return true;
}
function tagsFromLanguage(language, out) {
    if (complexLanguage(language, out))
        return;
    let sublang = language;
    const dash = language.indexOf('-');
    // An extended language subtag (three letters after the first subtag) replaces the language.
    if (dash >= 0 && language.length >= 6) {
        const next = language.indexOf('-', dash + 1);
        const extlang = next < 0 ? language.length - dash - 1 === 3 : next - dash - 1 === 3;
        if (extlang && /[a-z]/i.test(language[dash + 1]))
            sublang = language.slice(dash + 1);
    }
    const key = sublang.split('-', 1)[0];
    const list = OPEN_TYPE_LANGUAGES;
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        const code = list[mid][0];
        if (code < key)
            lo = mid + 1;
        else
            hi = mid;
    }
    if (lo < list.length && list[lo][0] === key) {
        for (let i = lo; i < list.length && out.length < MAX_TAGS; i++) {
            const [code, ot] = list[i];
            if (code !== key || ot === '')
                break;
            out.push(tag(ot));
        }
        return;
    }
    if (language.length === 3)
        out.push(tag(`${language.toUpperCase()} `));
}
function complexLanguage(language, out) {
    const first = language[0];
    const rest = language.slice(1);
    for (const [kind, letter, a, b, n, tags] of COMPLEX_LANGUAGES) {
        let hit = false;
        if (kind === 'subtag')
            hit = subtagMatches(language, a);
        else if (letter !== first)
            continue;
        else if (kind === 'lang')
            hit = rest === a || rest.startsWith(`${a}-`);
        else if (kind === 'eq')
            hit = rest === a;
        else
            hit = rest.slice(0, n) === a.slice(0, n) && subtagMatches(language, b);
        if (hit) {
            for (const t of tags)
                out.push(tag(t));
            return true;
        }
    }
    return false;
}
// The subtag occurs and is not followed by another letter or digit.
function subtagMatches(language, subtag) {
    for (let at = language.indexOf(subtag); at >= 0; at = language.indexOf(subtag, at + 1)) {
        const next = language[at + subtag.length];
        if (next === undefined || !/[A-Za-z0-9]/.test(next))
            return true;
    }
    return false;
}
