import type { AssStyleRecord, AssTrack } from '../ass/index.js';
export declare class EventCost {
    private static readonly BASE_MS;
    private static readonly EXACT_DIGITS;
    private static readonly POWERS_OF_TEN;
    private readonly track;
    private readonly styles;
    private readonly scale;
    private number;
    private tagSize;
    private tagScaleX;
    private tagScaleY;
    private tagBorder;
    private tagAxisBorder;
    private tagBlur;
    private tagBe;
    private glyphs;
    private points;
    private boxes;
    private boxCount;
    /** Set by `estimate`: a \t of the event animates its scale, size, rotation or shear. */
    animatesShape: boolean;
    /** Set by `estimate`: the name of the last \fn, '' for the font of the style. */
    fontName: string;
    constructor(track: AssTrack, height: number);
    estimate(ev: number): number;
    style(index: number): AssStyleRecord;
    private scan;
    private scanBlock;
    private static closingAt;
    private static isShapeTag;
    private static nameAt;
    private valueAt;
    private levelAt;
    private integer;
    private readDecimal;
    private static isDigit;
    private static countGlyphs;
    private static isSpace;
    private scanDrawing;
    private readNumber;
}
