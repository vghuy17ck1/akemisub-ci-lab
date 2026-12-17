import type { Face } from '../face.js';
import type { SizeMetrics } from '../metrics.js';
import type { GlyphOutline } from '../outline.js';
import { type UnscaledBlue } from './blues.js';
import type { AutohintOutline } from './outline.js';
import type { ClusterShaper } from './shaper.js';
import { type Axis } from './topo.js';
export interface UnscaledStyle {
    readonly styleIndex: number;
    readonly writingSystem: number;
    readonly digitsHaveSameWidth: boolean;
    readonly horiWidths: readonly number[];
    readonly maxWidth: number;
    readonly standardWidth: number;
    readonly edgeDistanceThreshold: number;
    readonly blues: readonly UnscaledBlue[];
}
export interface ScaledStyle {
    readonly writingSystem: number;
    readonly digitsHaveSameWidth: boolean;
    readonly xScale: number;
    readonly yScale: number;
    readonly xPpem: number;
    readonly maxWidth: number;
    readonly edgeDistanceThreshold: number;
    readonly standardWidth0: number;
    readonly isExtraLight: boolean;
}
export declare function computeUnscaledStyle(face: Face, styleIndex: number, gstyles: Uint16Array, shaper: ClusterShaper, outline: AutohintOutline, axis: Axis, scratchOutline: GlyphOutline): UnscaledStyle;
export declare function scaleStyle(face: Face, unscaled: UnscaledStyle, size: SizeMetrics): ScaledStyle;
