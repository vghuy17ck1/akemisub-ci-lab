import type { ShaperRouter } from '../shaping/shaper-router.js';
import type { EventLayoutArena } from './arena.js';
import type { ShaperFontCache } from './font-cache.js';
import type { ShapeCache } from './shape-cache.js';
/** @frameLoop */
export declare function splitStyleRuns(a: EventLayoutArena): void;
/** @frameLoop */
export declare function findShapeRuns(a: EventLayoutArena): void;
/**
 * Embedding levels one BiDi paragraph at a time, as ass_shaper_shape does.
 *
 * @frameLoop
 */
export declare function resolveBidiLevels(a: EventLayoutArena, matchBrackets: boolean): void;
/**
 * Shapes every run. False when a run's face cannot be set up, which fails the event as in libass.
 *
 * @frameLoop
 */
export declare function shapeText(a: EventLayoutArena, shapers: ShaperRouter, fonts: ShaperFontCache, cache: ShapeCache, language: string, kerning: boolean): boolean;
