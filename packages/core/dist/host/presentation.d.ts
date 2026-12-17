export type Presentation = 'inline'
/** An element that contains the video and the overlay is fullscreen. */
 | 'fullscreen'
/** The video element itself is fullscreen, or the iOS native player shows it. */
 | 'native-fullscreen' | 'pip'
/** The player moved into a Document Picture-in-Picture window. */
 | 'document-pip'
/** Playing on an AirPlay target. */
 | 'airplay'
/** Playing on a Remote Playback target (Cast). */
 | 'remote';
/** What the browser says, one flag each. */
export interface PresentationFlags {
    documentPip: boolean;
    pip: boolean;
    nativeFullscreen: boolean;
    airplay: boolean;
    remote: boolean;
    fullscreen: boolean;
}
export declare function createPresentationFlags(): PresentationFlags;
/** The most specific way the video is shown. */
export declare function choosePresentation(f: PresentationFlags): Presentation;
/** True where the page's elements, and so the overlay canvas, are on screen. */
export declare function overlayVisibleIn(presentation: Presentation): boolean;
/** Watches the browser's presentation events of one video and reads them with feature probes. */
export declare class PresentationWatcher {
    private readonly video;
    private readonly container;
    private readonly onChange;
    private readonly page;
    private readonly listener;
    private started;
    constructor(video: HTMLVideoElement, container: HTMLElement, onChange: () => void);
    start(): void;
    stop(): void;
    /** Reads the browser's state into `flags`. */
    read(flags: PresentationFlags): PresentationFlags;
}
