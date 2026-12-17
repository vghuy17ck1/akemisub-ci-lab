export function createHostColor() {
    return { matrix: null, primaries: null, transfer: null, fullRange: null };
}
/** Copies the colors in, and returns true when anything changed. */
export function setHostColor(out, colors) {
    const matrix = colors?.matrix ?? null;
    const primaries = colors?.primaries ?? null;
    const transfer = colors?.transfer ?? null;
    const fullRange = colors?.fullRange ?? null;
    const changed = out.matrix !== matrix ||
        out.primaries !== primaries ||
        out.transfer !== transfer ||
        out.fullRange !== fullRange;
    out.matrix = matrix;
    out.primaries = primaries;
    out.transfer = transfer;
    out.fullRange = fullRange;
    return changed;
}
/**
 * The subtitle conversion target for a decoded video, or null when the colors are unknown or RGB:
 * the renderer then leaves script colors as they are.
 */
export function colorSpaceOf(colors) {
    const matrix = colors?.matrix;
    if (!matrix)
        return null;
    const levels = colors?.fullRange === true ? 'PC' : 'TV';
    switch (matrix) {
        case 'bt709':
            return `BT.709 ${levels}`;
        case 'smpte170m':
        case 'bt470bg':
            return `BT.601 ${levels}`;
        case 'bt2020-ncl':
            return `BT.2020 ${levels}`;
        default:
            return null;
    }
}
/**
 * Asks the browser for the colors of the current frame of a video. Null before the first frame is
 * ready, without `VideoFrame`, or when the source is cross-origin without CORS (the frame cannot
 * be made then).
 */
export function probeVideoColors(video) {
    if (typeof VideoFrame !== 'function' || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
        return null;
    }
    try {
        const frame = new VideoFrame(video);
        const { matrix, primaries, transfer, fullRange } = frame.colorSpace;
        frame.close();
        return { matrix, primaries, transfer, fullRange };
    }
    catch {
        return null;
    }
}
