import type { Face } from './face.js';
import { type FontClass } from './font-class.js';
export declare const STYLE_ITALIC = 1;
export declare const STYLE_BOLD = 2;
export interface FontInfo {
    /** Microsoft-platform name ID 1 records, or FreeType's family name when there are none. */
    readonly families: readonly string[];
    /** Microsoft-platform name ID 4 records. */
    readonly fullNames: readonly string[];
    /** FT_Get_Postscript_Name, or undefined. */
    readonly postScriptName: string | undefined;
    /** FT_Get_PS_Font_Info succeeds: the face is driven by FreeType's CFF driver. */
    readonly isPostScript: boolean;
    /** ass_face_get_weight. */
    readonly weight: number;
    /** STYLE_ITALIC and STYLE_BOLD, as ass_face_get_style_flags. */
    readonly styleFlags: number;
    /** Class from OS/2 PANOSE and sFamilyClass, undefined when the font declares none. */
    readonly fontClass?: FontClass | undefined;
    /** OS/2 ulCodePageRange1, 0 when absent. */
    readonly codePages?: number;
}
/** libass get_font_info, or undefined when libass skips the face (no outlines or no family name). */
export declare function readFontInfo(face: Face): FontInfo | undefined;
/** FT_FACE_FLAG_SCALABLE for sfnt faces. */
export declare function isScalable(face: Face): boolean;
/** ass_face_get_weight. */
export declare function libassWeight(face: Face): number;
/** ass_face_get_style_flags: OS/2 fsSelection, else FreeType's flags from head.macStyle. */
export declare function libassStyleFlags(face: Face): number;
/**
 * ass_utf16be_to_utf8 into libass's 1024-byte buffer: unpaired surrogates become U+FFFD and the
 * name ends at the first U+0000.
 */
export declare function libassName(bytes: Uint8Array): string;
/** FT_Get_Postscript_Name for a face without variations (sfnt_get_ps_name). */
export declare function postScriptName(face: Face): string | undefined;
/**
 * Subtable index libass selects with ass_charmap_magic: the first Microsoft UCS-4 subtable, else
 * the first Microsoft BMP one, else the first Microsoft one, else FreeType's default, else the
 * first subtable. -1 when the face has no cmap.
 */
export declare function libassCharmap(face: Face): number;
