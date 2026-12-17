import { type Face, GlyphOutline } from '@akemisub/text';
import { type AssOutline } from './outline.js';
export interface GlyphOutlineResult {
    readonly ok: boolean;
    readonly advance: number;
    readonly asc: number;
    readonly desc: number;
}
export declare function buildGlyphOutline(face: Face, fontSize: number, glyphId: number, bold: number, italic: number, flags: number, out: AssOutline, scratch?: GlyphOutline): GlyphOutlineResult;
