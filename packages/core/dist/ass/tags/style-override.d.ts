import type { AssStyleRecord, AssTrack } from '../model.js';
import { type PackedAssStyles } from './pack-styles.js';
import type { AssTagProgram } from './tokenizer.js';
export declare const ASS_OVERRIDE_BIT_STYLE: number;
export declare const ASS_OVERRIDE_BIT_SELECTIVE_FONT_SCALE: number;
export declare const ASS_OVERRIDE_BIT_FONT_SIZE_FIELDS: number;
export declare const ASS_OVERRIDE_BIT_FONT_NAME: number;
export declare const ASS_OVERRIDE_BIT_COLORS: number;
export declare const ASS_OVERRIDE_BIT_ATTRIBUTES: number;
export declare const ASS_OVERRIDE_BIT_BORDER: number;
export declare const ASS_OVERRIDE_BIT_ALIGNMENT: number;
export declare const ASS_OVERRIDE_BIT_MARGINS: number;
export declare const ASS_OVERRIDE_FULL_STYLE: number;
export declare const ASS_OVERRIDE_BIT_JUSTIFY: number;
export declare const ASS_OVERRIDE_BIT_BLUR: number;
/** Which parts of the user style apply, one flag per ASS_OVERRIDE_* bit. Unlisted flags are off. */
export interface StyleOverrideFlags {
    /** Every group below except alignment, margins, justify and blur. */
    readonly style?: boolean;
    /** Keeps fontScale on positioned events too, which libass does by default. */
    readonly selectiveFontScale?: boolean;
    readonly fontSizeFields?: boolean;
    readonly fontName?: boolean;
    readonly colors?: boolean;
    readonly attributes?: boolean;
    readonly border?: boolean;
    readonly alignment?: boolean;
    readonly margins?: boolean;
    /** Takes every field of the user style, then the groups that are on. */
    readonly fullStyle?: boolean;
    readonly justify?: boolean;
    readonly blur?: boolean;
}
/** libass ASS_Style fields and units. Colors are 0xRRGGBBAA with AA as transparency. */
export interface UserStyle {
    readonly fontName?: string;
    /** Sizes are for a script with PlayResY 288 and scale with the script. */
    readonly fontSize?: number;
    readonly primaryColour?: number;
    readonly secondaryColour?: number;
    readonly outlineColour?: number;
    readonly backColour?: number;
    readonly bold?: number;
    readonly italic?: number;
    readonly underline?: number;
    readonly strikeOut?: number;
    /** 1 is 100 percent. */
    readonly scaleX?: number;
    readonly scaleY?: number;
    readonly spacing?: number;
    readonly angle?: number;
    readonly borderStyle?: number;
    readonly outline?: number;
    readonly shadow?: number;
    /** VALIGN_* plus HALIGN_*, as libass stores it. */
    readonly alignment?: number;
    readonly marginL?: number;
    readonly marginR?: number;
    readonly marginV?: number;
    readonly encoding?: number;
    readonly blur?: number;
    readonly justify?: number;
}
export interface StyleOverride {
    readonly style: UserStyle;
    readonly apply: StyleOverrideFlags;
}
export declare function styleOverrideBits(flags: StyleOverrideFlags): number;
/** Fills the fields the caller left out with a plain style and checks the rest. */
export declare function resolveUserStyle(style: UserStyle): AssStyleRecord;
/** The style table for events that are not positioned, or null when `bits` change no style. */
export declare function buildOverrideStyles(program: AssTagProgram, track: AssTrack, user: AssStyleRecord, bits: number): PackedAssStyles | null;
/** The styles the event reads: the user override unless the event is positioned. @frameLoop */
export declare function eventStyles(program: AssTagProgram, explicit: number): PackedAssStyles;
