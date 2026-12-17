/** Lower case with '_' as '-', as hb_language_from_string stores languages. */
export declare function normalizeLanguage(language: string): string;
/**
 * Script tags and language system tags to try, most preferred first (Script::tags_for_language).
 * `language` must be normalized; '' for none.
 */
export declare function otTags(script: number, language: string): {
    scripts: number[];
    languages: number[];
};
