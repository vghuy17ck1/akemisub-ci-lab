import { type GlyphOutline } from '@akemisub/text';
export declare const ORIENTATION_TRUETYPE = 0;
export declare const ORIENTATION_POSTSCRIPT = 1;
export declare const ORIENTATION_NONE = 2;
export declare function glyphOutlineOrientation(outline: GlyphOutline): number;
export declare function emboldenGlyphOutline(outline: GlyphOutline, strength: number): void;
