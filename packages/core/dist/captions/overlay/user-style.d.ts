import type { CaptionUserStyle } from '../../engine/engine-options.js';
export declare const USER_STYLE_PROPERTIES: readonly ["--akemisub-caption-font-scale", "--akemisub-caption-family", "--akemisub-caption-color", "--akemisub-caption-background", "--akemisub-caption-descendant-background", "--akemisub-caption-window", "--akemisub-caption-edge"];
/** Throws `invalid-argument` for a value the overlay cannot use. */
export declare function checkUserStyle(style: CaptionUserStyle): void;
/** The value of each custom property of `USER_STYLE_PROPERTIES`, null where the style leaves it. */
export declare function userStyleValues(style: CaptionUserStyle): (string | null)[];
