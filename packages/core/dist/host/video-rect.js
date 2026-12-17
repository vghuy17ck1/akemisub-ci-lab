// Where a video is drawn inside its element: the `object-fit` and `object-position` math, and the
// size of a canvas that covers it. Pure functions, so they run anywhere.
export function centeredPosition() {
    return { x: { value: 0.5, percent: true }, y: { value: 0.5, percent: true } };
}
const FITS = ['contain', 'cover', 'fill', 'none', 'scale-down'];
/** The computed `object-fit`, `contain` (the default of a video) for anything else. */
export function parseObjectFit(value) {
    return FITS.includes(value) ? value : 'contain';
}
function axis(token, start, end, out) {
    out.value = 0.5;
    out.percent = true;
    if (token === undefined)
        return;
    if (token === start)
        out.value = 0;
    else if (token === end)
        out.value = 1;
    else if (token.endsWith('%'))
        out.value = Number.parseFloat(token) / 100;
    else if (token.endsWith('px')) {
        out.value = Number.parseFloat(token);
        out.percent = false;
    }
    if (!Number.isFinite(out.value)) {
        out.value = 0.5;
        out.percent = true;
    }
}
/**
 * Reads a computed `object-position`, like `50% 50%` or `10px 20px`. A value this does not know,
 * such as a `calc()`, becomes the center.
 */
export function parseObjectPosition(value, out) {
    const tokens = value.trim().split(/\s+/);
    const first = tokens[0];
    const second = tokens[1];
    // a keyword for the vertical axis may come first: `top left`
    if (first === 'top' || first === 'bottom') {
        axis(second, 'left', 'right', out.x);
        axis(first, 'top', 'bottom', out.y);
    }
    else {
        axis(first, 'left', 'right', out.x);
        axis(second, 'top', 'bottom', out.y);
    }
    return out;
}
/** @frameLoop */
function offset(p, free) {
    return p.percent ? free * p.value : p.value;
}
/**
 * The rectangle a video fills in the content box of its element, like the browser lays it out for
 * `object-fit` and `object-position`. Coordinates are relative to the content box. `cover` and
 * `none` can give a rectangle larger than the box, with negative x or y.
 * A video of unknown size (0) fills the box.
 * @frameLoop
 */
export function videoRect(out, boxWidth, boxHeight, videoWidth, videoHeight, fit, position) {
    let width = boxWidth;
    let height = boxHeight;
    if (videoWidth > 0 && videoHeight > 0 && fit !== 'fill') {
        let scale = 1;
        if (fit !== 'none') {
            const sx = boxWidth / videoWidth;
            const sy = boxHeight / videoHeight;
            scale = fit === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
            if (fit === 'scale-down')
                scale = Math.min(1, scale);
        }
        width = videoWidth * scale;
        height = videoHeight * scale;
    }
    out.x = offset(position.x, boxWidth - width);
    out.y = offset(position.y, boxHeight - height);
    out.width = width;
    out.height = height;
    return out;
}
/**
 * The canvas backing size for a CSS size: `devicePixelRatio` times the size, scaled down (aspect
 * kept) when it is taller than `maxRenderHeight`. Never below 1 px.
 * @frameLoop
 */
export function renderSize(out, cssWidth, cssHeight, dpr, maxRenderHeight) {
    let width = cssWidth * dpr;
    let height = cssHeight * dpr;
    if (height > maxRenderHeight) {
        width = (width * maxRenderHeight) / height;
        height = maxRenderHeight;
    }
    out.width = Math.max(1, Math.round(width));
    out.height = Math.max(1, Math.round(height));
    return out;
}
