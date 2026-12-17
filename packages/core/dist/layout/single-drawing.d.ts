import type { EventLayoutArena } from './arena.js';
import type { FrameScaleState } from './scale.js';
/**
 * One glyph, a drawing, and no karaoke effect. Karaoke is the only stage that reads the effect, so
 * a drawing with one is left to the generic stages.
 *
 * @frameLoop
 */
export declare function isSingleDrawing(a: EventLayoutArena): boolean;
/** @frameLoop */
export declare function resolveSingleDrawing(a: EventLayoutArena): void;
/** @frameLoop */
export declare function measureSingleDrawing(a: EventLayoutArena, scale: FrameScaleState): void;
/** @frameLoop */
export declare function placeSingleDrawing(a: EventLayoutArena, evtType: number, alignment: number, justifyTag: number, maxTextWidth: number): void;
