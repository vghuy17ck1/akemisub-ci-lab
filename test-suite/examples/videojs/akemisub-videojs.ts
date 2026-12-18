// Video.js 10 (@videojs/html) with AkemiSub. Copy this file into your app and call
// `connectAkemiSub` once the player is on the page.
//
// - Each AkemiSub track gets an empty placeholder <track>, so the captions menu lists it.
// - When the menu selects a placeholder, the overlay shows the file behind it. When it selects a
//   subtitle track of the stream (hls.js, dash.js, native HLS), the overlay shows that track.
// - "Off" shows nothing.
//
// It depends on these parts of Video.js 10.7.0 (@videojs/html). Check them after an update:
// - `store.state` of <video-player> (`textTrackList`, `subtitlesShowing`, `selectSubtitlesTrack`) is
//   what the captions menu uses. The recipe only reads the track modes of the video.
// - The adapters (<hlsjs-video>, <dash-video>) keep their <video> in a shadow root, as `target`.
//   <track> children of the adapter reach that video.
// - The skin keeps <media-controls> in its shadow root and sets `data-visible` on it while the
//   controls show.
// - dash.js marks its TTML text tracks with `isTTML`.
import type { AkemiSubOverlay } from '@akemisub/element';

export interface AkemiSubTrackItem {
  /** Shown in the captions menu. It must be unique, the recipe finds the track by it. */
  label: string;
  language: string;
  /** URL of the ASS, SRT or WebVTT file. */
  src: string;
  type?: 'ass' | 'srt' | 'vtt';
}

export interface ConnectOptions {
  /** The element that holds the <track> children: <hlsjs-video>, <dash-video> or <video>. */
  media: HTMLElement;
  /** The real <video>. For the adapter elements it is their `target`. */
  video: HTMLVideoElement;
  /** An <akemisub-overlay> in the player. Give it `fonts` first. It must not have a `src`. */
  overlay: AkemiSubOverlay;
  tracks: readonly AkemiSubTrackItem[];
  /** The <media-controls> element. The overlay keeps its lines above the control bar. */
  controls?: HTMLElement;
  /** Height of the control bar in px. Default: the last <media-controls-group> in `controls`. */
  controlBarHeight?: () => number;
  /** Stream tracks AkemiSub takes over. Default: every one except dash.js TTML tracks. */
  renderStreamTrack?: (track: TextTrack) => boolean;
}

const isCaptions = (track: TextTrack): boolean =>
  track.kind === 'subtitles' || track.kind === 'captions';

// dash.js draws TTML itself, and tags its text track with `isTTML`
const notTtml = (track: TextTrack): boolean => (track as { isTTML?: boolean }).isTTML !== true;

/** Resolves when the browser has a text track for every placeholder. Returns them by label. */
function whenListed(video: HTMLVideoElement, labels: string[]): Promise<Map<string, TextTrack>> {
  const found = new Map<string, TextTrack>();
  return new Promise((resolve) => {
    const look = (): void => {
      for (const track of video.textTracks) {
        if (labels.includes(track.label) && track.kind === 'subtitles')
          found.set(track.label, track);
      }
      if (found.size < labels.length) return;
      video.textTracks.removeEventListener('addtrack', look);
      resolve(found);
    };
    video.textTracks.addEventListener('addtrack', look);
    look();
  });
}

/**
 * Returns the function that disconnects. To tear the player down, call it, remove the overlay and
 * wait for `overlay.stopped`, then remove the player. On WebKit give it about a second first.
 */
export async function connectAkemiSub(options: ConnectOptions): Promise<() => void> {
  const { media, video, overlay, tracks } = options;
  const renderStreamTrack = options.renderStreamTrack ?? notTtml;
  const placeholderEls = tracks.map((item) => {
    const el = document.createElement('track');
    el.kind = 'subtitles';
    el.label = item.label;
    el.srclang = item.language;
    media.append(el);
    return el;
  });
  const placeholders = await whenListed(
    video,
    tracks.map((item) => item.label),
  );
  const itemOf = new Map<TextTrack, AkemiSubTrackItem>();
  for (const item of tracks) itemOf.set(placeholders.get(item.label) as TextTrack, item);

  // The fallback track is a placeholder, so no extra "AkemiSub" entry shows up in the menu. The
  // engine moves it to the selected placeholder (below), for iPhone fullscreen and PiP.
  const [first] = itemOf.keys();
  overlay.options = { ...overlay.options, nativeFallback: first ? { track: first } : true };
  overlay.video = video;

  function sync(): void {
    // Only read the modes. Setting a track to `hidden` would make Video.js say that subtitles
    // are off, and it is the menu's job to set them.
    const showing = [...video.textTracks].find((t) => t.mode === 'showing' && isCaptions(t));
    const item = showing && itemOf.get(showing);
    if (showing && item) {
      overlay.track = undefined;
      overlay.src = item.src;
      overlay.type = item.type;
      overlay.language = item.language;
      overlay.subtitleEngine?.setNativeFallbackTrack(showing);
    } else if (showing && renderStreamTrack(showing)) {
      // A live track: AkemiSub draws the cues as they arrive and hides the browser's own drawing
      overlay.src = undefined;
      overlay.track = showing;
    } else {
      overlay.src = undefined;
      overlay.track = undefined;
    }
  }

  video.textTracks.addEventListener('change', sync);
  video.textTracks.addEventListener('addtrack', sync);
  // a new engine starts with the first placeholder as its fallback track
  overlay.addEventListener('akemisub-ready', sync);
  sync();

  let stopControls = (): void => {};
  const { controls } = options;
  if (controls) {
    const barHeight =
      options.controlBarHeight ??
      (() =>
        controls.querySelector('media-controls-group:last-of-type')?.getBoundingClientRect()
          .height ?? 0);
    // the controls report `data-visible` while they are shown
    const follow = (): void => {
      overlay.bottomInset = controls.hasAttribute('data-visible') ? barHeight() : 0;
    };
    const observer = new MutationObserver(follow);
    observer.observe(controls, { attributes: true, attributeFilter: ['data-visible'] });
    follow();
    stopControls = () => observer.disconnect();
  }

  return () => {
    video.textTracks.removeEventListener('change', sync);
    video.textTracks.removeEventListener('addtrack', sync);
    overlay.removeEventListener('akemisub-ready', sync);
    stopControls();
    overlay.src = undefined;
    overlay.track = undefined;
    for (const el of placeholderEls) el.remove();
  };
}
