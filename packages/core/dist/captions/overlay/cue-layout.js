import { avoidBoxCollisions, makeBox, moveBox } from './box.js';
// Axes to try, in order, when a cue box does not fit
const REGION_AXES = ['-y', '+y', '-x', '+x'];
const FREE_HORIZONTAL_AXES = ['-y', '+y', '-x', '+x'];
const FREE_VERTICAL_AXES = ['-x', '+x', '-y', '+y'];
/** A cue goes into its region when it asks for no placement of its own. */
export function cueUsesRegion(cue) {
    return cue.region !== null && cue.size === 100 && cue.vertical === '' && cue.line === 'auto';
}
/** The `line` as a number: a line count when snapping to lines, else a percentage. */
export function computeCueLine(cue) {
    if (cue.line === 'auto')
        return cue.snapToLines ? -1 : 100;
    return cue.line;
}
/** The `position` as a percentage of the width (height for vertical text). */
export function computeCuePosition(cue) {
    if (cue.position !== 'auto')
        return cue.position;
    switch (cue.align) {
        case 'start':
        case 'left':
            return 0;
        case 'right':
        case 'end':
            return 100;
        default:
            return 50;
    }
}
export function computeCuePositionAlign(cue, dir) {
    if (cue.positionAlign !== 'auto')
        return cue.positionAlign;
    switch (cue.align) {
        case 'start':
            return dir === 'ltr' ? 'line-left' : 'line-right';
        case 'end':
            return dir === 'ltr' ? 'line-right' : 'line-left';
        case 'center':
            return 'center';
        case 'left':
            return 'line-left';
        case 'right':
            return 'line-right';
    }
}
/** The size of the cue box as a percentage, cut so the box stays inside the viewport. */
export function computeCueSize(cue, dir) {
    const position = computeCuePosition(cue);
    const align = computeCuePositionAlign(cue, dir);
    let room = position;
    if (align === 'line-left')
        room = 100 - position;
    else if (align === 'center')
        room = (position <= 50 ? position : 100 - position) * 2;
    return Math.min(cue.size, room);
}
/** Cue left in percent of the region width, for the cues inside a region. */
export function computeRegionCueOffset(cue, dir) {
    const align = computeCuePositionAlign(cue, dir);
    return computeCuePosition(cue) - (align === 'line-right' ? 100 : align === 'center' ? 50 : 0);
}
/**
 * The box of a cue before it is moved to its line: sized by `size`, placed by `position`, at the
 * over edge of the container (top, or the side the lines start from in vertical text).
 * `measured` is the size across the cue: its height, or its width in vertical text.
 */
export function cueStartBox(cue, dir, container, measured) {
    const percent = computeCueSize(cue, dir) / 100;
    const align = computeCuePositionAlign(cue, dir);
    const position = computeCuePosition(cue) / 100;
    const horizontal = cue.vertical === '';
    const along = horizontal ? container.width : container.height;
    const length = percent * along;
    let from = position * along;
    if (align === 'center')
        from -= length / 2;
    else if (align === 'line-right')
        from -= length;
    if (horizontal)
        return makeBox(from, 0, length, measured);
    const left = cue.vertical === 'rl' ? container.width - measured : 0;
    return makeBox(left, from, measured, length);
}
/**
 * Places a cue box on its line and moves it clear of `boxes` and the container edges.
 * `lineHeight` is the height of one line of the cue text. Returns the final box.
 */
export function placeCue(container, cue, dir, measured, lineHeight, boxes) {
    const box = cueStartBox(cue, dir, container, measured);
    const line = computeCueLine(cue);
    const horizontal = cue.vertical === '';
    const dimension = horizontal ? container.height : container.width;
    // the lines count from the top, or from the side the vertical text starts from
    const forward = horizontal ? '+y' : cue.vertical === 'rl' ? '-x' : '+x';
    const backward = horizontal ? '-y' : cue.vertical === 'rl' ? '+x' : '-x';
    if (cue.snapToLines) {
        const step = lineHeight > 0 ? lineHeight : 1;
        const maxPosition = dimension + step;
        let position = step * Math.round(line);
        if (Math.abs(position) > maxPosition) {
            position = (position < 0 ? -1 : 1) * Math.ceil(maxPosition / step) * step;
        }
        if (line < 0)
            position += dimension;
        moveBox(box, forward, position);
        const axes = line < 0 ? [backward, forward] : [forward, backward];
        return avoidBoxCollisions(container, box, boxes, axes);
    }
    const extent = horizontal ? box.bottom - box.top : box.right - box.left;
    let position = (dimension * line) / 100;
    if (cue.lineAlign === 'center')
        position -= extent / 2;
    else if (cue.lineAlign === 'end')
        position -= extent;
    moveBox(box, forward, position);
    const axes = horizontal ? FREE_HORIZONTAL_AXES : FREE_VERTICAL_AXES;
    return avoidBoxCollisions(container, box, boxes, axes);
}
/** The box of a region, `contentHeight` tall, moved clear of `boxes`. */
export function placeRegion(container, region, contentHeight, boxes) {
    const width = (region.width / 100) * container.width;
    const left = (region.viewportAnchorX / 100) * container.width - (region.regionAnchorX / 100) * width;
    const top = (region.viewportAnchorY / 100) * container.height -
        (region.regionAnchorY / 100) * contentHeight;
    const box = makeBox(left, top, width, contentHeight);
    return avoidBoxCollisions(container, box, boxes, REGION_AXES);
}
