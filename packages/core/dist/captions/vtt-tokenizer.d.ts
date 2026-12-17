import type { CueNode } from './cue.js';
/** Parses WebVTT cue text into a `CueNode` tree per W3C WebVTT section 6.4. */
export declare function tokenizeVttCueText(input: string): CueNode[];
