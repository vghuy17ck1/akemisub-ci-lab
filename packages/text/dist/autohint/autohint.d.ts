import type { Face } from '../face.js';
import type { SizeMetrics } from '../metrics.js';
export declare class AutohintFace {
    private readonly face;
    private readonly isItalic;
    private readonly isFixedWidth;
    private gstyles;
    private shaper;
    private readonly unscaledStyles;
    private readonly scaledStyles;
    private readonly scratchGlyphOutline;
    private readonly outline;
    private readonly axis;
    private readonly horiAdvances;
    private readonly vertAdvances;
    private cachedXScale;
    private cachedYScale;
    private cachedXPpem;
    private cachedYPpem;
    constructor(face: Face);
    horiAdvance(glyph: number, size: SizeMetrics): number;
    vertAdvance(glyph: number, size: SizeMetrics, vAdvanceUnits: number): number;
    private ensureScale;
    private getScaledStyle;
}
