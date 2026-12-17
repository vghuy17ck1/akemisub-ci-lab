export declare const OPEN_TYPE_LANGUAGES: readonly (readonly [string, string])[];
/**
 * Rules for languages with several subtags, tried in order: [kind, first letter, subtag,
 * second subtag, prefix length, tags]. 'subtag' matches a subtag anywhere, 'lang' a language
 * range after the first letter, 'eq' the rest of the language exactly, and 'prefix' the first
 * characters after the first letter plus a subtag.
 */
export declare const COMPLEX_LANGUAGES: readonly (readonly [
    'subtag' | 'lang' | 'eq' | 'prefix',
    string,
    string,
    string,
    number,
    readonly string[]
])[];
