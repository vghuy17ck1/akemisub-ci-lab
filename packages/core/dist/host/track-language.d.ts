/** The primary language subtag of a BCP 47 tag, lower case, or undefined when it is not one. */
export declare function primaryLanguage(tag: string | null | undefined): string | undefined;
/** The full tag, like zh-Hant, when it looks like a language tag, else undefined. */
export declare function languageTagOf(tag: string | null | undefined): string | undefined;
/** The language tag of the first showing subtitle or caption track that has one. */
export declare function showingLanguageTag(tracks: Iterable<{
    kind: string;
    mode: string;
    language: string;
}>): string | undefined;
