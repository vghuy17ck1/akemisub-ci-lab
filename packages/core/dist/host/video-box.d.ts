import { type VideoRect } from './video-rect.js';
/** The displayed video, in CSS px from the padding box of the container. */
export declare function createVideoRect(): VideoRect;
/**
 * The part of `container` the picture of `video` covers, from `object-fit`, `object-position`, the
 * padding and border of the video, and its `videoWidth` and `videoHeight`. Before the size is
 * known, or when the video has no box (not in the page, `display: none`), the whole container.
 * Returns `out`.
 */
export declare function measureVideoRect(out: VideoRect, video: HTMLVideoElement, container: HTMLElement): VideoRect;
