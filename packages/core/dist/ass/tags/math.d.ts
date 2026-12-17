import type { AssStringTable, AssStyleArena, AssStyleRecord } from '../model.js';
import { assBswap32, numpad2align } from '../numbers.js';
import { PARSED_A } from './state.js';
export { assBswap32, numpad2align };
/** @frameLoop */
export declare function dtoi32(val: number): number;
/** @frameLoop */
export declare function calcAnim(newVal: number, oldVal: number, pwr: number): number;
/** @frameLoop */
export declare function calcAnimInt32(newVal: number, oldVal: number, pwr: number): number;
/** @frameLoop */
export declare function changeColor(oldColor: number, newColor: number, pwr: number): number;
/** @frameLoop */
export declare function changeAlpha(oldColor: number, newAlpha: number, pwr: number): number;
/** @frameLoop */
export declare function applyFade(color: number, fade: number): number;
/** @frameLoop */
export declare function interpolateAlpha(now: number, t1: number, t2: number, t3: number, t4: number, a1: number, a2: number, a3: number): number;
export declare function parseAlphaTag(str: string, start?: number): number;
export declare function parseColorTag(str: string, start?: number): number;
/** @frameLoop */
export declare function computeFontBold(bold: number): number;
/** @frameLoop */
export declare function computeFontItalic(italic: number): number;
export declare function lookupStyleStrict(styles: AssStyleArena | readonly AssStyleRecord[], name: string, strings?: AssStringTable): number;
export declare function assEventHasHardOverrides(text: string, end?: number): number;
export declare function cAtoi(str: string, start: number, end?: number): number;
export { PARSED_A };
