import type { EventLayoutArena } from './arena.js';
export declare const HALIGN_LEFT = 1;
export declare const HALIGN_CENTER = 2;
export declare const HALIGN_RIGHT = 3;
export declare const VALIGN_SUB = 0;
export declare const VALIGN_TOP = 4;
export declare const VALIGN_CENTER = 8;
/** @frameLoop */
export declare function reorderText(a: EventLayoutArena, lineSpacing: number): void;
/** How far a line of `width` moves right in the text box, from the horizontal alignment and the justify. @frameLoop */
export declare function lineShift(halign: number, justify: number, maxTextWidth: number, maxWidth: number, width: number): number;
/** @frameLoop */
export declare function alignLines(a: EventLayoutArena, evtType: number, alignment: number, justifyTag: number, maxTextWidth: number): void;
/** @frameLoop */
export declare function computeStringBbox(a: EventLayoutArena): void;
/** @frameLoop */
export declare function applyBaselineShear(a: EventLayoutArena): void;
