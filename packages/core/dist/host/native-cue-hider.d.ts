export declare const HIDE_ATTRIBUTE = "data-akemisub-cues";
/** Turns the hiding rule on a video on and off. */
export declare class NativeCueHider {
    private readonly video;
    private holds;
    private overlayVisible;
    constructor(video: HTMLVideoElement);
    /** Whether the overlay is on screen: only then are the native cues hidden. */
    setOverlayVisible(visible: boolean): void;
    /**
     * Asks for the native cues to be hidden while the overlay is visible. Several callers can ask;
     * the returned function gives the request back.
     */
    hold(): () => void;
    /** True while the rule is on the video. */
    get hiding(): boolean;
    release(): void;
    private apply;
}
