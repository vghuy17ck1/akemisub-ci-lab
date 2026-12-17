/** Language id 0 is "none". Ids index this table. */
export const LANGUAGES = ['', 'ja', 'zh', 'ko'];
export function languageName(id) {
    return id === 0 ? undefined : LANGUAGES[id];
}
export function languageId(language) {
    switch (language?.toLowerCase()) {
        case 'ja':
            return 1;
        case 'zh':
            return 2;
        case 'ko':
            return 3;
        default:
            return 0;
    }
}
// OS/2 ulCodePageRange1 bits: 17 is 932, 18 is 936, 19 is 949, 20 is 950, 21 is 1361.
const CP_JA = 1 << 17;
const CP_ZH = (1 << 18) | (1 << 20);
const CP_KO = (1 << 19) | (1 << 21);
// Family name hints, checked in this order. Long words match anywhere in the name, short codes
// only as a word of their own or after "CJK".
const WORDS_KO = ['malgun', 'nanum', 'apple sd', 'batang', 'gulim', 'dotum', 'gungsuh', 'korean'];
const WORDS_ZH = [
    'simsun',
    'simhei',
    'songti',
    'heiti',
    'kaiti',
    'fangsong',
    'ming',
    'yahei',
    'jhenghei',
    'pingfang',
    'chinese',
];
const WORDS_JA = ['gothic', 'mincho', 'meiryo', 'hiragino', 'kozuka', 'tsuku', 'japanese'];
const CODES_KO = ['kr'];
const CODES_ZH = ['sc', 'tc', 'hk', 'cn', 'tw', 'hans', 'hant'];
const CODES_JA = ['jp'];
/** The one language a face is made for, from its code pages first and then its names. */
export function faceLanguage(families, codePages) {
    const bits = codePages ?? 0;
    const ja = (bits & CP_JA) !== 0;
    const zh = (bits & CP_ZH) !== 0;
    const ko = (bits & CP_KO) !== 0;
    if (ja && !zh && !ko)
        return 'ja';
    if (zh && !ja && !ko)
        return 'zh';
    if (ko && !ja && !zh)
        return 'ko';
    for (const family of families) {
        const hint = nameHint(family);
        if (hint)
            return hint;
    }
    return undefined;
}
function nameHint(family) {
    const lower = family.toLowerCase();
    const tokens = family
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .toLowerCase()
        .split(/[^a-z0-9]+/);
    const hasCode = (codes) => codes.some((code) => tokens.includes(code) || tokens.some((t) => t === `cjk${code}`));
    const hasWord = (words) => words.some((w) => lower.includes(w));
    if (hasWord(WORDS_KO) || hasCode(CODES_KO))
        return 'ko';
    if (hasWord(WORDS_ZH) || hasCode(CODES_ZH))
        return 'zh';
    if (hasWord(WORDS_JA) || hasCode(CODES_JA))
        return 'ja';
    return undefined;
}
// Common requested families, for when the requested face is not loaded.
const KNOWN_CLASSES = {
    arial: 'sans',
    helvetica: 'sans',
    verdana: 'sans',
    tahoma: 'sans',
    calibri: 'sans',
    'segoe ui': 'sans',
    'trebuchet ms': 'sans',
    'microsoft yahei': 'sans',
    meiryo: 'sans',
    'ms gothic': 'sans',
    'ms pgothic': 'sans',
    'yu gothic': 'sans',
    'malgun gothic': 'sans',
    'times new roman': 'serif',
    georgia: 'serif',
    cambria: 'serif',
    garamond: 'serif',
    simsun: 'serif',
    'ms mincho': 'serif',
    'ms pmincho': 'serif',
    'yu mincho': 'serif',
    batang: 'serif',
    'courier new': 'mono',
    consolas: 'mono',
    'lucida console': 'mono',
    'comic sans ms': 'script',
};
export function knownFontClass(family) {
    return KNOWN_CLASSES[family.toLowerCase()];
}
