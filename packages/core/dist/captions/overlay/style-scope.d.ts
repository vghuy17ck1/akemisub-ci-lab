import type { CaptionStyleRule } from '../cue.js';
/** The selector for a rule, or null when none of its parts can be matched. */
export declare function scopeSelector(rule: CaptionStyleRule): string | null;
/** The `cue` layer of the overlay: the rules of the file, below the user's own choices. */
export declare function buildCueCss(rules: readonly CaptionStyleRule[]): string;
