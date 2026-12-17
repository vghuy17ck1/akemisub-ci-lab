import { type AssEvalBuffer, type AssVector } from './state.js';
import { type AssTagProgram } from './tokenizer.js';
/**
 * The position that the \move op `ip` gives at `timeMs`, set on `out`. Only the position changes
 * with time in an event whose one time dependent tag is the move.
 *
 * @frameLoop
 */
export declare function evaluateMovePosition(program: AssTagProgram, ip: number, eventIndex: number, timeMs: number, out: AssEvalBuffer): void;
/** @frameLoop */
export declare function evaluateEvent(program: AssTagProgram, eventIndex: number, timeMs: number, layoutRes: AssVector, out: AssEvalBuffer): number;
