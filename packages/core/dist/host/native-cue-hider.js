// Hides the browser's own rendering of text track cues while the overlay shows the same lines, and
// lets them show again where the overlay cannot be seen (native fullscreen, PiP, AirPlay), so the
// two are never on screen together. One rule is added to the page once. Each video turns it on
// with an attribute, so other videos on the page keep their native cues.
export const HIDE_ATTRIBUTE = 'data-akemisub-cues';
const RULE = `video[${HIDE_ATTRIBUTE}]::cue { visibility: hidden; opacity: 0; }`;
const STYLE_ID = 'akemisub-native-cues';
// Roots that already have the rule, so a second host on the page adds nothing
const ready = new WeakSet();
function ensureRule(root) {
    if (ready.has(root))
        return;
    ready.add(root);
    // A constructed sheet is not an inline style, so a strict `style-src` does not block it
    if ('adoptedStyleSheets' in root && typeof CSSStyleSheet === 'function') {
        try {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync(RULE);
            root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
            return;
        }
        catch {
            // fall through to a style element
        }
    }
    const owner = root instanceof Document ? root : root.ownerDocument;
    const style = owner.createElement('style');
    style.id = STYLE_ID;
    style.textContent = RULE;
    (root instanceof Document ? (root.head ?? root.documentElement) : root).append(style);
}
/** Turns the hiding rule on a video on and off. */
export class NativeCueHider {
    video;
    holds = 0;
    overlayVisible = true;
    constructor(video) {
        this.video = video;
    }
    /** Whether the overlay is on screen: only then are the native cues hidden. */
    setOverlayVisible(visible) {
        this.overlayVisible = visible;
        this.apply();
    }
    /**
     * Asks for the native cues to be hidden while the overlay is visible. Several callers can ask;
     * the returned function gives the request back.
     */
    hold() {
        this.holds++;
        this.apply();
        let released = false;
        return () => {
            if (released)
                return;
            released = true;
            this.holds--;
            this.apply();
        };
    }
    /** True while the rule is on the video. */
    get hiding() {
        return this.video.hasAttribute(HIDE_ATTRIBUTE);
    }
    release() {
        this.holds = 0;
        this.apply();
    }
    apply() {
        const hide = this.holds > 0 && this.overlayVisible;
        if (hide) {
            ensureRule(this.video.getRootNode());
            this.video.setAttribute(HIDE_ATTRIBUTE, '');
        }
        else {
            this.video.removeAttribute(HIDE_ATTRIBUTE);
        }
    }
}
