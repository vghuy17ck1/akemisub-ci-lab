import { ShapeFont } from '@akemisub/text';
import type { AssTagProgram } from '../ass/tags/tokenizer.js';
import type { FontSet, FontSets } from '../fonts/font-set.js';
/** FontSet per font description, keyed by the tag program's family string id. */
export declare class FontSetCache {
    private familyId;
    private bold;
    private italic;
    private vertical;
    private language;
    private sets;
    private count;
    /** The sets of the track's descriptions used so far. */
    get used(): readonly FontSet[];
    /** Call when the font manager's sets change, such as when font data arrives. */
    clear(): void;
    /** @frameLoop */
    get(fonts: FontSets, program: AssTagProgram, familyId: number, bold: number, italic: number, vertical: number, language: number): FontSet | undefined;
    private add;
}
/** A face of a FontSet at one size, set up as libass's get_hb_font sets up its HarfBuzz font. */
export interface ShaperFont {
    /** Names the font object in `ShapeCache` keys. */
    readonly id: number;
    readonly faceIndex: number;
    readonly size: number;
    readonly font: ShapeFont;
}
/** Shaping fonts per FontSet face and size. */
export declare class ShaperFontCache {
    private readonly bySet;
    private nextId;
    clear(): void;
    /** @frameLoop */
    get(set: FontSet, faceIndex: number, size: number): ShaperFont | undefined;
    private add;
}
