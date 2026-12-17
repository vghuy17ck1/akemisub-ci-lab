// The language of the subtitles the player shows, for the renderer's CJK glyph choice.
/** The primary language subtag of a BCP 47 tag, lower case, or undefined when it is not one. */
export function primaryLanguage(tag) {
    const primary = tag?.split(/[-_]/, 1)[0]?.toLowerCase();
    return primary !== undefined && /^[a-z]{2,3}$/.test(primary) ? primary : undefined;
}
/** The full tag, like zh-Hant, when it looks like a language tag, else undefined. */
export function languageTagOf(tag) {
    const trimmed = tag?.trim();
    return trimmed && primaryLanguage(trimmed) !== undefined ? trimmed : undefined;
}
/** The language tag of the first showing subtitle or caption track that has one. */
export function showingLanguageTag(tracks) {
    for (const track of tracks) {
        if (track.mode !== 'showing' || (track.kind !== 'subtitles' && track.kind !== 'captions')) {
            continue;
        }
        const tag = languageTagOf(track.language);
        if (tag !== undefined)
            return tag;
    }
    return undefined;
}
