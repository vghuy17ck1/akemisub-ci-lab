export const NORMALIZATION_NONE = 0;
export const NORMALIZATION_DECOMPOSED = 1;
/** Composes marks onto bases, never base to base. */
export const NORMALIZATION_COMPOSED_DIACRITICS = 2;
/** Decomposes fully and recomposes. */
export const NORMALIZATION_COMPOSED_DIACRITICS_NO_SHORT_CIRCUIT = 3;
export const NORMALIZATION_AUTO = 4;
export const ZERO_WIDTH_MARKS_NONE = 0;
export const ZERO_WIDTH_MARKS_BY_GDEF_EARLY = 1;
export const ZERO_WIDTH_MARKS_BY_GDEF_LATE = 2;
export const DEFAULT_SHAPER = {
    normalizationPreference: NORMALIZATION_AUTO,
    gposTag: 0,
    zeroWidthMarks: ZERO_WIDTH_MARKS_BY_GDEF_LATE,
    fallbackPosition: true,
};
// Used with AAT morx: no mark zeroing or fallback positioning.
export const DUMBER_SHAPER = {
    normalizationPreference: NORMALIZATION_AUTO,
    gposTag: 0,
    zeroWidthMarks: ZERO_WIDTH_MARKS_NONE,
    fallbackPosition: false,
};
