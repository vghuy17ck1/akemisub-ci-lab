import { type SegmentBuffer } from './segment-buffer.js';
export declare class TileKernels {
    readonly tileOrder: number;
    readonly tileSize: number;
    readonly fullValue: number;
    readonly mergeTile: Uint8Array;
    private readonly res;
    private readonly touched;
    private readonly delta;
    private readonly va;
    private readonly va1;
    private readonly va2;
    constructor(tileOrder: number);
    /** @frameLoop */
    fillSolid(buf: Uint8Array, offset: number, stride: number, set: boolean): void;
    /** @frameLoop */
    fillHalfplane(buf: Uint8Array, offset: number, stride: number, a: number, b: number, c: number, scale: number): void;
    /** @frameLoop */
    private updateBorderLine;
    /** @frameLoop */
    fillGeneric(buf: Uint8Array, offset: number, stride: number, lines: SegmentBuffer, first: number, count: number, winding: number): void;
    /** @frameLoop */
    merge(buf: Uint8Array, offset: number, stride: number): void;
}
