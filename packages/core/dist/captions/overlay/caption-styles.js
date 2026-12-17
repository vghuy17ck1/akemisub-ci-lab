// The stylesheet of the caption overlay. It lives in a shadow root, so page CSS does not reach the
// cues and cue styles do not reach the page. Layers keep the order of the rules: the base look,
// then the cue styles of the file, then the user's choices.
export const LAYER_ORDER = '@layer base, cue, user;';
export const BASE_CSS = `${LAYER_ORDER}
@layer base {
  :host {
    display: block;
    position: absolute;
    pointer-events: none;
    overflow: hidden;
  }
  [data-part="root"] {
    position: absolute;
    inset: 0;
    font-family: var(--akemisub-family, sans-serif);
    font-size: calc(var(--akemisub-size, 16px) * var(--akemisub-caption-font-scale, 1));
    line-height: normal;
    color: var(--akemisub-color, #fff);
  }
  [data-part="probe"] {
    position: absolute;
    visibility: hidden;
    white-space: pre;
  }
  [data-part="cue-display"], [data-part="region"] {
    position: absolute;
    box-sizing: border-box;
    margin: 0;
  }
  [data-part="cue-display"] {
    unicode-bidi: plaintext;
    white-space: pre-line;
    overflow-wrap: break-word;
  }
  [data-part="cue-display"][data-vertical="rl"] {
    writing-mode: vertical-rl;
  }
  [data-part="cue-display"][data-vertical="lr"] {
    writing-mode: vertical-lr;
  }
  [data-part="region"] {
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    overflow: hidden;
  }
  [data-part="region"] > [data-part="cue-display"] {
    position: relative;
  }
  [data-part="cue"] {
    display: inline;
    pointer-events: auto;
    user-select: text;
    background-color: var(--akemisub-background, rgb(0 0 0 / 0.8));
    box-decoration-break: clone;
    -webkit-box-decoration-break: clone;
  }
}
@layer user {
  [data-part="root"] {
    font-family: var(--akemisub-caption-family, revert-layer);
  }
  [data-part="cue-display"], [data-part="region"] {
    background-color: var(--akemisub-caption-window, revert-layer);
  }
  [data-part="cue"], [data-part="cue"] * {
    color: var(--akemisub-caption-color, revert-layer);
    font-family: var(--akemisub-caption-family, revert-layer);
    text-shadow: var(--akemisub-caption-edge, revert-layer);
  }
  [data-part="cue"] {
    background-color: var(--akemisub-caption-background, revert-layer);
  }
  [data-part="cue"] * {
    background-color: var(--akemisub-caption-descendant-background, revert-layer);
  }
}`;
/** The stylesheets of the shadow root. A constructed sheet needs no `unsafe-inline` in a CSP. */
export class ShadowStyles {
    sheets = [];
    elements = [];
    constructor(root, count) {
        const adopt = 'adoptedStyleSheets' in root && typeof CSSStyleSheet.prototype.replaceSync === 'function';
        for (let i = 0; i < count; i++) {
            if (adopt) {
                this.sheets.push(new CSSStyleSheet());
            }
            else {
                // only where constructed sheets are missing, and it needs `style-src 'unsafe-inline'`
                const style = root.ownerDocument.createElement('style');
                root.append(style);
                this.elements.push(style);
            }
        }
        if (adopt)
            root.adoptedStyleSheets = this.sheets;
    }
    set(index, css) {
        const sheet = this.sheets[index];
        if (sheet)
            sheet.replaceSync(css);
        else
            this.elements[index].textContent = css;
    }
}
