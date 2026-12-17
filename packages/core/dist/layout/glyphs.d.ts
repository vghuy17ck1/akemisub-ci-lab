import type { AssTagProgram } from '../ass/tags/tokenizer.js';
import type { OutlineCache } from '../geometry/outline-cache.js';
import type { EventLayoutArena } from './arena.js';
import type { FrameScaleState } from './scale.js';
/** @frameLoop */
export declare function retrieveGlyphs(a: EventLayoutArena, program: AssTagProgram, scale: FrameScaleState, outlines: OutlineCache): void;
/** @frameLoop */
export declare function preliminaryLayout(a: EventLayoutArena): void;
