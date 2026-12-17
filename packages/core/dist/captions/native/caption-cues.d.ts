import type { CaptionCue } from '../cue.js';
import { type NativeCue } from './native-cue.js';
/** True where the browser has `VTTRegion`. Probed once by the caller, not decided by browser name. */
export declare function supportsVttRegions(scope?: object): boolean;
/** One cue, with its settings copied. `regions` says whether `VTTRegion` can be used. */
export declare function captionCueToNative(cue: CaptionCue, regions: boolean): NativeCue;
/** All cues of a file, sorted by start time. */
export declare function captionCuesToNative(cues: readonly CaptionCue[], regions?: boolean): NativeCue[];
