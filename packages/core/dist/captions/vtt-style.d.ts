import type { CaptionStyleRule } from './cue.js';
/** Parses a WebVTT `STYLE` block body into sanitized `CaptionStyleRule`s. */
export declare function parseVttStyleBlock(cssText: string): CaptionStyleRule[];
