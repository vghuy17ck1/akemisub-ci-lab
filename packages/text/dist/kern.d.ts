export interface KernSubtable {
    /** Absolute offset of the subtable, header included. */
    readonly offset: number;
    readonly length: number;
    readonly format: number;
    readonly horizontal: boolean;
    readonly crossStream: boolean;
    /** OpenType minimum or override bits, or the Apple variation bit. */
    readonly coverage: number;
    /** Absolute offset of the format-specific body. */
    readonly body: number;
}
export declare function readKern(view: DataView, offset: number, length: number): KernSubtable[];
/** Kerning value for a glyph pair in a format 0, 2 or 3 subtable; 0 when absent. */
export declare function kernPairValue(view: DataView, sub: KernSubtable, left: number, right: number): number;
