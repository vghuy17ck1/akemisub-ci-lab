import type { TrackData } from '../../aat.js';
import { type Buffer } from '../buffer.js';
import type { ShapeFont } from '../font.js';
/** Tracking in font units for one direction at `ptem`, interpolated between tracks and sizes. */
export declare function trackingValue(view: DataView, data: TrackData, ptem: number, track: number): number;
/** Adds the tracking to the advance of the first glyph of each grapheme. */
export declare function applyTrak(font: ShapeFont, b: Buffer): void;
