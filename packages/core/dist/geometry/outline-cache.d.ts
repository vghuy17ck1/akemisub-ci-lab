import { type Face } from '@akemisub/text';
import type { DrawingKernel, StrokeKernel } from '../kernels/kernel-types.js';
import { AssOutline, type AssRect } from './outline.js';
export interface CachedOutline {
    readonly id: number;
    readonly valid: boolean;
    readonly outline0: AssOutline;
    readonly outline1: AssOutline;
    readonly cbox: AssRect;
    readonly advance: number;
    readonly asc: number;
    readonly desc: number;
    readonly sizeBytes: number;
    readonly isSolid: boolean;
}
export declare const DEFAULT_OUTLINE_MAX = 3000;
/** The glyph limit when none is given. Only Chromium browsers report the device memory. */
export declare function defaultOutlineMax(): number;
export declare class OutlineCache {
    private readonly glyphMap;
    private readonly drawingMap;
    private readonly borderMap;
    private readonly lru;
    private readonly lruKind;
    private readonly stroker;
    private readonly boxEntry;
    private nextId;
    maxEntries: number;
    maxPointsSeen: number;
    private readonly scratch;
    private readonly borderScratch;
    hits: number;
    misses: number;
    drawingKernel: DrawingKernel | null;
    strokeKernel: StrokeKernel | null;
    constructor(maxEntries?: number);
    get entries(): number;
    /** @frameLoop */
    boxOutline(): CachedOutline;
    clear(): void;
    /** @frameLoop */
    getGlyph(faceUid: number, face: Face, fontSize: number, faceIndex: number, glyphIndex: number, bold: number, italic: number, flags: number): CachedOutline;
    private static exactCopy;
    private buildGlyph;
    private parseDrawing;
    getDrawing(text: string): CachedOutline;
    /** @frameLoop */
    getBorder(src: CachedOutline, borderX: number, borderY: number, scaleOrdX: number, scaleOrdY: number): CachedOutline | undefined;
    private stroke;
    private buildBorder;
    private track;
}
