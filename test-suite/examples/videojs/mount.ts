// Builds a Video.js 10 player with one of the adapters, an overlay and the recipe, as the tests
// and index.html use them.
import '@videojs/html/video/player';
import '@videojs/html/video/skin';
import '@videojs/html/media/dash-video';
import '@videojs/html/media/hlsjs-video';
import type { EngineFontSource, WorkerLike } from '@akemisub/core';
import type { AkemiSubOverlay } from '@akemisub/element';
import '@akemisub/element/define';
import { type AkemiSubTrackItem, connectAkemiSub } from './akemisub-videojs.ts';

// `store.state` is a snapshot: read it again after each change
export interface PlayerStore {
  readonly state: {
    subtitlesShowing: boolean;
    textTrackList: { id: string; label: string; mode: string }[];
    selectSubtitlesTrack(id: string | null): void;
  };
}

export interface MountedPlayer {
  player: HTMLElement & { store: PlayerStore };
  media: HTMLElement & { target: HTMLVideoElement };
  overlay: AkemiSubOverlay;
  controls: HTMLElement;
  stop(): void;
}

export async function mount(
  host: HTMLElement,
  options: {
    tag: 'hlsjs-video' | 'dash-video';
    src: string;
    tracks: AkemiSubTrackItem[];
    fonts: EngineFontSource[];
    createWorker: () => WorkerLike;
  },
): Promise<MountedPlayer> {
  host.innerHTML = `<video-player><video-skin style="display:block;width:320px;height:180px">
    <${options.tag} src="${options.src}" muted playsinline></${options.tag}>
    <akemisub-overlay default-family="Lato"></akemisub-overlay>
  </video-skin></video-player>`;
  const player = host.querySelector('video-player') as MountedPlayer['player'];
  // `target` is protected in the types, but it is the public way to reach the <video>
  const media = host.querySelector(options.tag) as unknown as MountedPlayer['media'];
  const overlay = host.querySelector('akemisub-overlay') as AkemiSubOverlay;
  const skin = host.querySelector('video-skin') as HTMLElement;
  const controls = skin.shadowRoot?.querySelector('media-controls') as HTMLElement;
  overlay.fonts = options.fonts;
  overlay.options = { createWorker: options.createWorker, backend: 'canvas2d' };
  const stop = await connectAkemiSub({
    media,
    video: media.target,
    overlay,
    tracks: options.tracks,
    controls,
  });
  return { player, media, overlay, controls, stop };
}
