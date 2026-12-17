import type { FontClass } from '@akemisub/text';
export type LanguageId = 0 | 1 | 2 | 3;
/** Language id 0 is "none". Ids index this table. */
export declare const LANGUAGES: readonly ["", "ja", "zh", "ko"];
export type Language = 'ja' | 'zh' | 'ko';
export declare function languageName(id: LanguageId): Language | undefined;
export declare function languageId(language: string | undefined): LanguageId;
/** The one language a face is made for, from its code pages first and then its names. */
export declare function faceLanguage(families: readonly string[], codePages: number | undefined): Language | undefined;
export declare function knownFontClass(family: string): FontClass | undefined;
