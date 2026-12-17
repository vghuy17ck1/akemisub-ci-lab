import type { Face } from '../face.js';
import { type GlyphOutline } from '../outline.js';
import type { AutohintOutline } from './outline.js';
import type { ClusterShaper } from './shaper.js';
import { type StyleClass } from './styles-data.js';
import { type Axis } from './topo.js';
export interface UnscaledBlue {
    position: number;
    overshoot: number;
    ascender: number;
    descender: number;
    flags: number;
}
export interface WidthResult {
    readonly widths: number[];
    readonly standardWidth: number;
    readonly edgeDistanceThreshold: number;
}
export declare function computeDefaultBlues(face: Face, style: StyleClass, shaper: ClusterShaper, scratchOutline: GlyphOutline): UnscaledBlue[];
export declare function sortAndQuantizeWidths(widths: number[], threshold: number): void;
export declare function computeDefaultHoriWidths(face: Face, style: StyleClass, shaper: ClusterShaper, outline: AutohintOutline, axis: Axis, scratchOutline: GlyphOutline): WidthResult;
