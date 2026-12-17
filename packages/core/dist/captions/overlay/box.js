export function makeBox(left, top, width, height) {
    return { top, left, right: left + width, bottom: top + height };
}
export function moveBox(box, axis, delta) {
    switch (axis) {
        case '+x':
            box.left += delta;
            box.right += delta;
            break;
        case '-x':
            box.left -= delta;
            box.right -= delta;
            break;
        case '+y':
            box.top += delta;
            box.bottom += delta;
            break;
        case '-y':
            box.top -= delta;
            box.bottom -= delta;
            break;
    }
}
export function boxesCollide(a, b) {
    return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
}
function collidesWithAny(box, boxes) {
    for (const other of boxes)
        if (boxesCollide(box, other))
            return true;
    return false;
}
export function isWithin(container, box) {
    return (box.top >= 0 && box.bottom <= container.height && box.left >= 0 && box.right <= container.width);
}
function isOutOfBounds(container, box, axis) {
    switch (axis) {
        case '+x':
            return box.left < 0;
        case '-x':
            return box.right > container.width;
        case '+y':
            return box.top < 0;
        case '-y':
            return box.bottom > container.height;
    }
}
function insideFraction(container, box) {
    const x = Math.max(0, Math.min(container.width, box.right) - Math.max(0, box.left));
    const y = Math.max(0, Math.min(container.height, box.bottom) - Math.max(0, box.top));
    return (x * y) / (container.height * container.width);
}
/**
 * Moves `box` one px at a time along each axis in turn until it is inside the container and clear
 * of `boxes`. Returns the first position that fits, else the one with the largest share of its
 * area inside, else the starting position.
 */
export function avoidBoxCollisions(container, box, boxes, axes) {
    const start = { ...box };
    let current = box;
    let best;
    let bestFraction = -1;
    for (const axis of axes) {
        while (isOutOfBounds(container, current, axis) ||
            (isWithin(container, current) && collidesWithAny(current, boxes))) {
            moveBox(current, axis, 1);
        }
        if (isWithin(container, current))
            return current;
        const fraction = insideFraction(container, current);
        if (fraction > bestFraction) {
            best = { ...current };
            bestFraction = fraction;
        }
        current = { ...start };
    }
    return best ?? start;
}
