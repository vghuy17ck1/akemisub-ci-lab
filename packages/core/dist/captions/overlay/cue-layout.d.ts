import type { CaptionCue, CaptionRegion } from '../cue.js';
import { type Box, type Size } from './box.js';
export type TextDirection = 'ltr' | 'rtl';
type PositionAlign = 'line-left' | 'center' | 'line-right';
export type LayoutCue = Pick<CaptionCue, 'snapToLines' | 'vertical' | 'line' | 'lineAlign' | 'position' | 'positionAlign' | 'size' | 'align'>;
/** A cue goes into its region when it asks for no placement of its own. */
export declare function cueUsesRegion(cue: Pick<CaptionCue, 'region' | 'size' | 'vertical' | 'line'>): boolean;
/** The `line` as a number: a line count when snapping to lines, else a percentage. */
export declare function computeCueLine(cue: Pick<LayoutCue, 'line' | 'snapToLines'>): number;
/** The `position` as a percentage of the width (height for vertical text). */
export declare function computeCuePosition(cue: Pick<LayoutCue, 'position' | 'align'>): number;
export declare function computeCuePositionAlign(cue: Pick<LayoutCue, 'positionAlign' | 'align'>, dir: TextDirection): PositionAlign;
/** The size of the cue box as a percentage, cut so the box stays inside the viewport. */
export declare function computeCueSize(cue: LayoutCue, dir: TextDirection): number;
/** Cue left in percent of the region width, for the cues inside a region. */
export declare function computeRegionCueOffset(cue: LayoutCue, dir: TextDirection): number;
/**
 * The box of a cue before it is moved to its line: sized by `size`, placed by `position`, at the
 * over edge of the container (top, or the side the lines start from in vertical text).
 * `measured` is the size across the cue: its height, or its width in vertical text.
 */
export declare function cueStartBox(cue: LayoutCue, dir: TextDirection, container: Size, measured: number): Box;
/**
 * Places a cue box on its line and moves it clear of `boxes` and the container edges.
 * `lineHeight` is the height of one line of the cue text. Returns the final box.
 */
export declare function placeCue(container: Size, cue: LayoutCue, dir: TextDirection, measured: number, lineHeight: number, boxes: readonly Box[]): Box;
/** The box of a region, `contentHeight` tall, moved clear of `boxes`. */
export declare function placeRegion(container: Size, region: CaptionRegion, contentHeight: number, boxes: readonly Box[]): Box;
export {};
