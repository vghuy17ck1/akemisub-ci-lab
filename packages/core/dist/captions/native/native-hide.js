// Hides the browser's own drawing of cues on a video while AkemiSub draws them. The rules match
// the video by an attribute, so they leave other videos alone, and they go away with the last user.
export const HIDDEN_ATTRIBUTE = 'data-akemisub-native-hidden';
// ::cue styles the cue text in Chromium, Firefox and Safari. Safari and Chromium also draw the
// cues in a container element that the second rule hides.
const CSS = `video[${HIDDEN_ATTRIBUTE}]::cue {
  visibility: hidden;
  opacity: 0;
  background: transparent;
  text-shadow: none;
}
video[${HIDDEN_ATTRIBUTE}]::-webkit-media-text-track-container {
  visibility: hidden;
}
`;
const users = new WeakMap();
const sheets = new WeakMap();
function root(video) {
    const node = video.getRootNode();
    return node instanceof ShadowRoot ? node : video.ownerDocument;
}
function addRules(video, scope) {
    if ('adoptedStyleSheets' in scope && typeof CSSStyleSheet.prototype.replaceSync === 'function') {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(CSS);
        scope.adoptedStyleSheets = [...scope.adoptedStyleSheets, sheet];
        return { sheet, style: null, count: 0 };
    }
    const style = video.ownerDocument.createElement('style');
    style.textContent = CSS;
    (scope instanceof ShadowRoot ? scope : video.ownerDocument.head).append(style);
    return { sheet: null, style, count: 0 };
}
/** Hides the native cues of the video. Returns the function that shows them again. */
export function hideNativeCues(video) {
    const scope = root(video);
    let sheet = sheets.get(scope);
    if (!sheet) {
        sheet = addRules(video, scope);
        sheets.set(scope, sheet);
    }
    sheet.count++;
    users.set(video, (users.get(video) ?? 0) + 1);
    video.setAttribute(HIDDEN_ATTRIBUTE, '');
    let done = false;
    return () => {
        if (done)
            return;
        done = true;
        const left = (users.get(video) ?? 1) - 1;
        users.set(video, left);
        if (left === 0)
            video.removeAttribute(HIDDEN_ATTRIBUTE);
        const own = sheets.get(scope);
        if (own && --own.count === 0) {
            own.style?.remove();
            if (own.sheet) {
                scope.adoptedStyleSheets = scope.adoptedStyleSheets.filter((s) => s !== own.sheet);
            }
            sheets.delete(scope);
        }
    };
}
