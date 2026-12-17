// Puts an absolutely positioned element over a video that is somewhere else in the page.
/** Sets left, top, width and height of `element` so it covers the box of `video`. */
export function coverVideo(element, video) {
    const view = element.ownerDocument.defaultView;
    const box = video.getBoundingClientRect();
    const parent = element.offsetParent;
    // a fixed element is placed from the viewport, so the scroll position does not count
    const fixed = parent === null && getComputedStyle(element).position === 'fixed';
    let originX = fixed ? 0 : -(view?.scrollX ?? 0);
    let originY = fixed ? 0 : -(view?.scrollY ?? 0);
    // a static body is not the containing block: the page origin is
    const body = element.ownerDocument.body;
    if (parent !== null && (parent !== body || getComputedStyle(body).position !== 'static')) {
        const rect = parent.getBoundingClientRect();
        originX = rect.left + parent.clientLeft - parent.scrollLeft;
        originY = rect.top + parent.clientTop - parent.scrollTop;
    }
    const style = element.style;
    style.left = `${box.left - originX}px`;
    style.top = `${box.top - originY}px`;
    style.width = `${box.width}px`;
    style.height = `${box.height}px`;
}
