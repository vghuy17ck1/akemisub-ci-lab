// How the video is shown right now: inline, in element fullscreen, in a native player (iOS
// fullscreen, Picture-in-Picture, AirPlay) or in a Document PiP window. The overlay is only
// visible where the page's own elements are: a native player shows the video alone, and then the
// browser's own cues have to be shown instead (M18).
import { composedContains } from './composed-contains.js';
export function createPresentationFlags() {
    return {
        documentPip: false,
        pip: false,
        nativeFullscreen: false,
        airplay: false,
        remote: false,
        fullscreen: false,
    };
}
/** The most specific way the video is shown. */
export function choosePresentation(f) {
    if (f.documentPip)
        return 'document-pip';
    if (f.pip)
        return 'pip';
    if (f.nativeFullscreen)
        return 'native-fullscreen';
    if (f.airplay)
        return 'airplay';
    if (f.remote)
        return 'remote';
    if (f.fullscreen)
        return 'fullscreen';
    return 'inline';
}
/** True where the page's elements, and so the overlay canvas, are on screen. */
export function overlayVisibleIn(presentation) {
    return (presentation === 'inline' || presentation === 'fullscreen' || presentation === 'document-pip');
}
const VIDEO_EVENTS = [
    'enterpictureinpicture',
    'leavepictureinpicture',
    'webkitpresentationmodechanged',
    'webkitbeginfullscreen',
    'webkitendfullscreen',
    'webkitcurrentplaybacktargetiswirelesschanged',
];
const DOCUMENT_EVENTS = ['fullscreenchange', 'webkitfullscreenchange'];
const REMOTE_EVENTS = ['connect', 'connecting', 'disconnect'];
function documentPip() {
    return globalThis.documentPictureInPicture;
}
/** Watches the browser's presentation events of one video and reads them with feature probes. */
export class PresentationWatcher {
    video;
    container;
    onChange;
    page;
    listener = () => this.onChange();
    started = false;
    constructor(video, container, onChange) {
        this.video = video;
        this.container = container;
        this.onChange = onChange;
        this.page = video.ownerDocument;
    }
    start() {
        if (this.started)
            return;
        this.started = true;
        for (const type of VIDEO_EVENTS)
            this.video.addEventListener(type, this.listener);
        for (const type of DOCUMENT_EVENTS)
            this.page.addEventListener(type, this.listener);
        for (const type of REMOTE_EVENTS)
            this.video.remote?.addEventListener(type, this.listener);
        documentPip()?.addEventListener('enter', this.listener);
    }
    stop() {
        if (!this.started)
            return;
        this.started = false;
        for (const type of VIDEO_EVENTS)
            this.video.removeEventListener(type, this.listener);
        for (const type of DOCUMENT_EVENTS)
            this.page.removeEventListener(type, this.listener);
        for (const type of REMOTE_EVENTS)
            this.video.remote?.removeEventListener(type, this.listener);
        documentPip()?.removeEventListener('enter', this.listener);
    }
    /** Reads the browser's state into `flags`. */
    read(flags) {
        const { video, container } = this;
        const doc = video.ownerDocument;
        const pipWindow = documentPip()?.window;
        flags.documentPip = pipWindow != null && pipWindow.document === doc;
        flags.pip =
            doc.pictureInPictureElement === video ||
                video.webkitPresentationMode === 'picture-in-picture';
        const full = doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
        flags.nativeFullscreen =
            full === video ||
                video.webkitPresentationMode === 'fullscreen' ||
                video.webkitDisplayingFullscreen === true;
        flags.airplay = video.webkitCurrentPlaybackTargetIsWireless === true;
        flags.remote = video.remote?.state === 'connected';
        flags.fullscreen = full !== null && full !== video && composedContains(full, container);
        return flags;
    }
}
