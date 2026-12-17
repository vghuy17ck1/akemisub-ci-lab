export declare class CffIndex {
    readonly count: number;
    private readonly view;
    private readonly offSize;
    private readonly offsets;
    private readonly dataBase;
    /** Absolute offset just past the INDEX. */
    readonly end: number;
    constructor(view: DataView, at: number, cff2: boolean, table: string);
    /** Absolute start of item i. */
    start(i: number): number;
    /** Absolute end of item i. */
    stop(i: number): number;
    private offset;
}
/** A DICT operand: an integer, or a real number already rounded to 16.16 by FreeType's rules. */
export interface DictEntry {
    /** Operator, 1200 + b1 for escaped operators. */
    readonly op: number;
    /** Raw operand byte offsets, kept so FontMatrix can be re-read with dynamic scaling. */
    readonly operandStarts: readonly number[];
    readonly ints: readonly number[];
    readonly fixed: readonly number[];
}
/** Parses a DICT. In CFF2, `blend` keeps only the default-instance values. */
export declare function parseDict(view: DataView, start: number, end: number, table: string, regionCount: () => number): DictEntry[];
export declare function findEntry(entries: readonly DictEntry[], op: number): DictEntry | undefined;
interface Read {
    value: number;
    next: number;
}
export declare function readInt(view: DataView, p: number, end: number, table: string): Read;
/** cff_parse_real without scaling. */
export declare function readReal(view: DataView, p: number, end: number, table: string): Read;
/** A normalized font matrix [xx, yx, xy, yy, dx, dy] in 16.16 and its scaled units per em. */
export interface FontMatrix {
    readonly m: readonly number[];
    readonly scale: number;
}
export declare function readFontMatrix(view: DataView, entry: DictEntry, end: number, table: string): FontMatrix | undefined;
/** cffobjs.c: divide by |yy| (or |yx|) so the y scale is 1, and drop fractional offsets. */
export declare function normalizeMatrix(matrix: FontMatrix): FontMatrix;
/** Top DICT matrix times a Font DICT matrix (FT_Matrix_Multiply_Scaled), then normalized. */
export declare function combineMatrix(top: FontMatrix, sub: FontMatrix): FontMatrix;
export {};
