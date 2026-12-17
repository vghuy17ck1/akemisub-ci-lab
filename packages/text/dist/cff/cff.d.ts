import type { Face } from '../face.js';
import { type GlyphOutline } from '../outline.js';
import { CffIndex, type FontMatrix } from './parse.js';
interface Subfont {
    readonly subrs: CffIndex | undefined;
    readonly defaultWidth: number;
    readonly nominalWidth: number;
    readonly vsindex: number;
    readonly matrix: FontMatrix | undefined;
}
export declare class CffOutlines {
    readonly cff2: boolean;
    readonly isCid: boolean;
    private readonly view;
    private readonly base;
    private readonly end;
    private readonly table;
    private readonly upem;
    private readonly charStrings;
    private readonly globalSubrs;
    private readonly fdArray;
    private readonly fdSelect;
    private readonly charset;
    private readonly vstore;
    private readonly topMatrix;
    private readonly subfonts;
    private readonly evaluator;
    constructor(face: Face, cff2: boolean);
    get glyphCount(): number;
    /** Region count of an ItemVariationData in the CFF2 VariationStore. */
    regionCount(vsindex: number): number;
    load(glyph: number, xScale: number, yScale: number, out: GlyphOutline): void;
    /** Charstring width (CFF only) in font units as 16.16, or the Private DICT default. */
    width(glyph: number): number;
    private run;
    subfont(glyph: number): Subfont;
    get globals(): CffIndex;
    get dataView(): DataView;
    /** seac: glyph for a Standard Encoding code, or -1. CID fonts use the code as the glyph. */
    seacGlyph(code: number): number;
    glyphCharstring(glyph: number, out: Int32Array): void;
    private fdIndex;
    private readSubfont;
}
export {};
