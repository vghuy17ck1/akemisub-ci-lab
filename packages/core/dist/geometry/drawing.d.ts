import { type AssOutline, type AssRect } from './outline.js';
declare class DrawingTokenBuffer {
    types: Uint8Array<ArrayBuffer>;
    px: Int32Array<ArrayBuffer>;
    py: Int32Array<ArrayBuffer>;
    count: number;
    clear(): void;
    push(type: number, x: number, y: number): void;
}
export declare function parseAssDrawing(text: string, outline: AssOutline, cbox: AssRect, tokens?: DrawingTokenBuffer): boolean;
export {};
