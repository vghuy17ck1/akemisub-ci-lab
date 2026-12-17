import { AkemiSubOverlay } from './overlay-element.js';
/** Registers the element. Does nothing without a DOM, or when the name is taken. */
export function defineAkemiSubOverlay(tag = 'akemisub-overlay') {
    if (typeof customElements === 'undefined' || customElements.get(tag) !== undefined)
        return;
    customElements.define(tag, AkemiSubOverlay);
}
