// The shadow root of the element. `#layers` is the container of the engine: the subtitle canvas
// and the caption layer go in it, over the video.
export const OVERLAY_CSS = `
:host { display: block; position: relative; }
:host([hidden]) { display: none; }
:host([for]), :host([data-covers]) { position: absolute; pointer-events: none; }
::slotted(video) { display: block; }
#layers { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
`;
