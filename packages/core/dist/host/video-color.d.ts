import type { ColorSpace } from '../render/color-matrix.js';
/** The members of a `VideoColorSpace` used here. */
export interface VideoColors {
    matrix?: string | null;
    primaries?: string | null;
    transfer?: string | null;
    fullRange?: boolean | null;
}
/** What the host reports about the colors. The object is reused. */
export interface HostColor {
    matrix: string | null;
    primaries: string | null;
    transfer: string | null;
    fullRange: boolean | null;
}
export declare function createHostColor(): HostColor;
/** Copies the colors in, and returns true when anything changed. */
export declare function setHostColor(out: HostColor, colors: VideoColors | null): boolean;
/**
 * The subtitle conversion target for a decoded video, or null when the colors are unknown or RGB:
 * the renderer then leaves script colors as they are.
 */
export declare function colorSpaceOf(colors: VideoColors | null): ColorSpace | null;
/**
 * Asks the browser for the colors of the current frame of a video. Null before the first frame is
 * ready, without `VideoFrame`, or when the source is cross-origin without CORS (the frame cannot
 * be made then).
 */
export declare function probeVideoColors(video: HTMLVideoElement): VideoColors | null;
