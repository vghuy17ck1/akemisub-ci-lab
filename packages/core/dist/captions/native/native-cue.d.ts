import type { CueAlign, CueLineAlign, CuePositionAlign, CueVertical } from '../cue.js';
/** The fields of a `VTTRegion` that the native player can use. */
export interface NativeRegion {
    readonly id: string;
    readonly width: number;
    readonly lines: number;
    readonly regionAnchorX: number;
    readonly regionAnchorY: number;
    readonly viewportAnchorX: number;
    readonly viewportAnchorY: number;
    readonly scroll: '' | 'up';
}
/** A cue ready to become a `VTTCue`. `text` is WebVTT cue markup, already escaped. */
export interface NativeCue {
    /** Seconds. */
    readonly start: number;
    /** Seconds. */
    readonly end: number;
    readonly text: string;
    readonly vertical: CueVertical;
    readonly snapToLines: boolean;
    readonly line: number | 'auto';
    readonly lineAlign: CueLineAlign;
    readonly position: number | 'auto';
    readonly positionAlign: CuePositionAlign;
    readonly size: number;
    readonly align: CueAlign;
    readonly region: NativeRegion | null;
}
export declare function createNativeCue(start: number, end: number, text: string): NativeCue;
/** Escapes text for WebVTT cue markup. */
export declare function escapeCueText(text: string): string;
