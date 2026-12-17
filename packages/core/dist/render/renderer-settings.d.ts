export interface RendererMargins {
    readonly top: number;
    readonly bottom: number;
    readonly left: number;
    readonly right: number;
}
/** ASS_FEATURE_*. Turn on only what the script was written for. */
export interface RendererFeatures {
    /** Line breaks by Unicode UAX #14. Not supported yet, so true throws `not-supported`. */
    readonly wrapUnicode?: boolean;
    /** Matches paired brackets in bidirectional text (UAX #9 rule N0). */
    readonly bidiBrackets?: boolean;
    /** Shapes and reorders all lines of an event as one text, whatever its \fe value. */
    readonly wholeTextLayout?: boolean;
}
export type RendererFeature = keyof RendererFeatures;
/** The settings a renderer takes at creation or later, all optional. */
export interface RendererSettingsUpdate {
    readonly fontScale?: number;
    readonly margins?: RendererMargins;
    readonly useMargins?: boolean;
    readonly linePosition?: number;
    readonly bottomInset?: number;
    readonly pixelAspect?: number;
    readonly features?: RendererFeatures;
    readonly language?: string | undefined;
}
/** Throws `invalid-argument` (or `not-supported`) for the first bad value in an update. */
export declare function checkRendererSettings(update: RendererSettingsUpdate): void;
export declare function checkLanguage(value: string | undefined): string | undefined;
export declare function checkFontScale(value: number): number;
export declare function checkMargins(m: RendererMargins): RendererMargins;
/** 0 keeps the position of the script, up to 100 percent of the frame height. */
export declare function checkLinePosition(value: number): number;
/** Pixels of the frame, 0 or more. */
export declare function checkBottomInset(value: number): number;
/** 0 derives the aspect ratio from the storage size. */
export declare function checkPixelAspect(value: number): number;
export declare function checkBoolean(name: string, value: boolean): boolean;
/** Throws for a feature name that does not exist or one that is not available. */
export declare function checkFeature(name: string, enable: boolean): void;
