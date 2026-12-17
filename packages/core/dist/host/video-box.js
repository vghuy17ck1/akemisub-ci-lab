// Reads the layout of a video element and its container and turns it into the rectangle the
// subtitle canvas covers. Call it on resize, not per frame: it reads styles and forces layout.
import { centeredPosition, parseObjectFit, parseObjectPosition, videoRect, } from './video-rect.js';
/** The displayed video, in CSS px from the padding box of the container. */
export function createVideoRect() {
    return { x: 0, y: 0, width: 0, height: 0 };
}
const position = centeredPosition();
const inside = createVideoRect();
/**
 * The part of `container` the picture of `video` covers, from `object-fit`, `object-position`, the
 * padding and border of the video, and its `videoWidth` and `videoHeight`. Before the size is
 * known, or when the video has no box (not in the page, `display: none`), the whole container.
 * Returns `out`.
 */
export function measureVideoRect(out, video, container) {
    const fullWidth = container.clientWidth;
    const fullHeight = container.clientHeight;
    const style = getComputedStyle(video);
    const padLeft = Number.parseFloat(style.paddingLeft) || 0;
    const padTop = Number.parseFloat(style.paddingTop) || 0;
    const boxWidth = video.clientWidth - padLeft - (Number.parseFloat(style.paddingRight) || 0);
    const boxHeight = video.clientHeight - padTop - (Number.parseFloat(style.paddingBottom) || 0);
    if (!video.isConnected || !container.isConnected || boxWidth <= 0 || boxHeight <= 0) {
        out.x = 0;
        out.y = 0;
        out.width = fullWidth;
        out.height = fullHeight;
        return out;
    }
    videoRect(inside, boxWidth, boxHeight, video.videoWidth, video.videoHeight, parseObjectFit(style.objectFit), parseObjectPosition(style.objectPosition, position));
    // getBoundingClientRect includes CSS transforms of the video and its parents, so the canvas
    // follows a transformed player; the size does not scale with it.
    const v = video.getBoundingClientRect();
    const c = container.getBoundingClientRect();
    out.x = v.left - c.left - container.clientLeft + video.clientLeft + padLeft + inside.x;
    out.y = v.top - c.top - container.clientTop + video.clientTop + padTop + inside.y;
    out.width = inside.width;
    out.height = inside.height;
    return out;
}
