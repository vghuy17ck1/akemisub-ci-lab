// hls.js and dash.js on a video, with the small fixture streams. Both play through Media Source
// Extensions, so the video is fed in segments like on a real site.
import * as dashjs from 'dashjs';
import Hls from 'hls.js';
import { onCleanup } from './video-fixture.ts';

export const HLS_URL = new URL('../fixtures/stream/hls/master.m3u8', import.meta.url).href;
export const DASH_URL = new URL('../fixtures/stream/dash/video.mpd', import.meta.url).href;

/** True when the browser has what hls.js needs (Media Source Extensions). */
export const hlsSupported = (): boolean => Hls.isSupported();

function firstFrame(video: HTMLVideoElement): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    video.addEventListener('loadeddata', () => resolve(), { once: true });
    video.addEventListener('error', () => reject(new Error('the stream did not load')), {
      once: true,
    });
  });
}

/** Loads the HLS stream with hls.js. Subtitles stay off the screen: the tests read them. */
export async function openHls(video: HTMLVideoElement): Promise<Hls> {
  const hls = new Hls();
  hls.subtitleDisplay = false;
  onCleanup(() => hls.destroy());
  const ready = firstFrame(video);
  hls.loadSource(HLS_URL);
  hls.attachMedia(video);
  await ready;
  return hls;
}

/** Loads the DASH stream with dash.js. */
export async function openDash(
  video: HTMLVideoElement,
  options: { ttmlDiv?: HTMLDivElement; textLang?: string } = {},
): Promise<dashjs.MediaPlayerClass> {
  const player = dashjs.MediaPlayer().create();
  onCleanup(() => player.destroy());
  player.initialize(video, undefined, false);
  // dash.js does not switch its text track reliably once the stream has started, so pick it up front
  if (options.textLang) player.setInitialMediaSettingsFor('text', { lang: options.textLang });
  // the rendering div can only be attached once the player has the video
  if (options.ttmlDiv) player.attachTTMLRenderingDiv(options.ttmlDiv);
  const ready = firstFrame(video);
  player.attachSource(DASH_URL);
  await ready;
  return player;
}
