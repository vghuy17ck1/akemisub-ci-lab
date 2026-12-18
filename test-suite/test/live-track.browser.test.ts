// A live TextTrack as a source: cues that come later show up, the mode of the track is not touched,
// and the browser's own drawing of its cues is hidden while AkemiSub draws them.
import { SubtitleEngine } from '@akemisub/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page, server } from 'vitest/browser';
import { LiveTrackWatcher } from '../../packages/core/dist/captions/live-track.js';
import { hideNativeCues } from '../../packages/core/dist/captions/native/native-hide.js';
import { canReadCanvas } from '../src/gpu-features.ts';
import {
  canLoadTestVideo,
  cleanup,
  engines,
  lato,
  loadSource,
  makeContainer,
  makeVideo,
  seekTo,
  tracker,
} from '../src/video-fixture.ts';

beforeEach(async (context) => {
  if (server.browser === 'webkit' && !(await canLoadTestVideo())) context.skip();
});

afterEach(cleanup);

async function decode(base64: string): Promise<Uint8ClampedArray> {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d') as CanvasRenderingContext2D;
  context.drawImage(bitmap, 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height).data;
}

// pixels whose color differs by more than a rounding step
function differing(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  expect(a.length).toBe(b.length);
  let count = 0;
  for (let i = 0; i < a.length; i += 4) {
    const delta = Math.max(
      Math.abs((a[i] as number) - (b[i] as number)),
      Math.abs((a[i + 1] as number) - (b[i + 1] as number)),
      Math.abs((a[i + 2] as number) - (b[i + 2] as number)),
    );
    if (delta > 8) count++;
  }
  return count;
}

const HIDDEN = 'data-akemisub-native-hidden';

async function setup() {
  const container = makeContainer(320, 180);
  const video = makeVideo(container, 'inset:0;width:100%;height:100%');
  await loadSource(video);
  const engine = await SubtitleEngine.create({
    video,
    container,
    createWorker: tracker.create,
    backend: 'canvas2d',
    defaultFamily: 'Lato',
    nativeFallback: false,
  });
  engines.push(engine);
  await engine.setFonts({ fonts: [{ name: 'Lato', data: await lato() }] });
  // hidden, as hls.js and dash.js leave a track the player does not show itself
  const track = video.addTextTrack('subtitles', 'Live', 'en');
  track.mode = 'hidden';
  return { container, video, engine, track };
}

const shownText = (container: HTMLElement) =>
  (
    container.querySelector('[data-akemisub-captions]') as HTMLElement | null
  )?.shadowRoot?.querySelector('[data-part="cue-display"]')?.textContent ?? '';

async function showAt(container: HTMLElement, video: HTMLVideoElement, seconds: number) {
  await seekTo(video, seconds);
  await expect.poll(() => shownText(container), { timeout: 5000 }).not.toBe('');
}

describe('a live TextTrack', () => {
  it('shows cues that were there, and cues added later', async () => {
    const { container, video, engine, track } = await setup();
    track.addCue(new VTTCue(1, 2, 'First cue'));
    await engine.select(await engine.load({ track }));
    await showAt(container, video, 1.5);
    expect(shownText(container)).toContain('First cue');
    // an hls.js style update: a cue arrives while the track is shown
    track.addCue(new VTTCue(3, 4, 'Cue that came late'));
    await seekTo(video, 3.5);
    await expect
      .poll(() => shownText(container), { timeout: 5000 })
      .toContain('Cue that came late');
  });

  it('shows a cue that arrives while the video is paused at its time', async () => {
    const { container, video, engine, track } = await setup();
    track.addCue(new VTTCue(3, 4, 'Elsewhere'));
    await engine.select(await engine.load({ track }));
    await seekTo(video, 0.75);
    expect(video.paused).toBe(true);
    // a text segment of hls.js or dash.js that comes after the seek
    track.addCue(new VTTCue(0.5, 1, 'Late for the seek'));
    await expect.poll(() => shownText(container), { timeout: 5000 }).toContain('Late for the seek');
  });

  it('shows cues that arrive during a seek, and after it, while paused', async () => {
    const { container, video, engine, track } = await setup();
    await engine.select(await engine.load({ track }));
    const seeked = seekTo(video, 0.75);
    // the cue comes while the seek is still running
    track.addCue(new VTTCue(0.5, 1, 'During the seek'));
    await seeked;
    await expect.poll(() => shownText(container), { timeout: 5000 }).toContain('During the seek');
    // a second cue of the same time, one step later, also while paused
    await new Promise((resolve) => setTimeout(resolve, 700));
    track.addCue(new VTTCue(0.6, 1, 'After the seek'));
    const everything = () =>
      (container.querySelector('[data-akemisub-captions]') as HTMLElement).shadowRoot?.textContent;
    await expect.poll(everything, { timeout: 5000 }).toContain('After the seek');
  });

  it('shows a caption file and a live track that are selected while paused at a cue', async () => {
    const { container, video, engine, track } = await setup();
    await seekTo(video, 1.5);
    const vtt = ['WEBVTT', '', '00:01.000 --> 00:02.000', 'From a file', ''].join('\n');
    const file = await engine.load({ text: vtt });
    await engine.select(file);
    await expect.poll(() => shownText(container), { timeout: 5000 }).toContain('From a file');
    track.addCue(new VTTCue(1, 2, 'From the track'));
    await engine.select(await engine.load({ track }));
    await expect.poll(() => shownText(container), { timeout: 5000 }).toContain('From the track');
  });

  it('shows a cue that arrives after the video played and was paused', async () => {
    const { container, video, engine, track } = await setup();
    await engine.select(await engine.load({ track }));
    video.muted = true;
    await video.play();
    await expect.poll(() => video.currentTime, { timeout: 5000 }).toBeGreaterThan(0.3);
    video.pause();
    await seekTo(video, 0.75);
    track.addCue(new VTTCue(0.5, 1, 'After play and pause'));
    await expect
      .poll(() => shownText(container), { timeout: 5000 })
      .toContain('After play and pause');
  });

  it('drops a removed cue and shows the text of a changed one', async () => {
    const { container, video, engine, track } = await setup();
    const first = new VTTCue(1, 2, 'Going away');
    const second = new VTTCue(3, 4, 'Before');
    track.addCue(first);
    track.addCue(second);
    await engine.select(await engine.load({ track }));
    await showAt(container, video, 1.5);
    track.removeCue(first);
    await expect.poll(() => shownText(container), { timeout: 5000 }).toBe('');
    second.text = 'After';
    await seekTo(video, 3.5);
    await expect.poll(() => shownText(container), { timeout: 5000 }).toContain('After');
  });

  it('keeps cue settings', async () => {
    const { container, video, engine, track } = await setup();
    const cue = new VTTCue(1, 2, 'Up here');
    cue.snapToLines = false;
    cue.line = 10;
    track.addCue(cue);
    await engine.select(await engine.load({ track }));
    await showAt(container, video, 1.5);
    const area = container.querySelector('[data-akemisub-captions]') as HTMLElement;
    const display = area.shadowRoot?.querySelector('[data-part="cue-display"]');
    const box = (display as HTMLElement).getBoundingClientRect();
    expect(box.top - area.getBoundingClientRect().top).toBeLessThan(40);
  });

  it('never changes the mode of the track', async () => {
    const { video, engine, track } = await setup();
    track.addCue(new VTTCue(1, 2, 'Cue'));
    const loaded = await engine.load({ track });
    await engine.select(loaded);
    expect(track.mode).toBe('hidden');
    await seekTo(video, 1.5);
    await engine.select(null);
    await engine.unload(loaded);
    expect(track.mode).toBe('hidden');
    track.mode = 'showing';
    await engine.select(await engine.load({ track }));
    expect(track.mode).toBe('showing');
  });

  it('hides the native cues while it is selected, and shows them again after', async () => {
    const { video, engine, track } = await setup();
    track.addCue(new VTTCue(1, 2, 'Cue'));
    const loaded = await engine.load({ track });
    expect(video.hasAttribute(HIDDEN)).toBe(false);
    await engine.select(loaded);
    expect(video.hasAttribute(HIDDEN)).toBe(true);
    // where constructed sheets exist, no <style> element is added
    const constructed = 'adoptedStyleSheets' in document;
    const sheets = () =>
      [...document.querySelectorAll('style')].filter((s) => s.textContent?.includes(HIDDEN));
    if (constructed) {
      expect(sheets()).toHaveLength(0);
      const rules = document.adoptedStyleSheets.map((sheet) =>
        [...sheet.cssRules].map((r) => r.cssText).join(''),
      );
      expect(rules.some((text) => text.includes(HIDDEN))).toBe(true);
    } else {
      expect(sheets()).toHaveLength(1);
    }
    await engine.select(null);
    expect(video.hasAttribute(HIDDEN)).toBe(false);
    expect(sheets()).toHaveLength(0);
    expect(document.adoptedStyleSheets).toHaveLength(0);
    await engine.select(loaded);
    expect(video.hasAttribute(HIDDEN)).toBe(true);
    await engine.unload(loaded);
    expect(video.hasAttribute(HIDDEN)).toBe(false);
  });

  it('shows the native cues again when the engine is destroyed', async () => {
    const { video, engine, track } = await setup();
    track.addCue(new VTTCue(1, 2, 'Cue'));
    await engine.select(await engine.load({ track }));
    expect(video.hasAttribute(HIDDEN)).toBe(true);
    engine.destroy();
    expect(video.hasAttribute(HIDDEN)).toBe(false);
  });

  it('does not hide the native cues of an ordinary file track', async () => {
    const { video, engine } = await setup();
    await engine.select(await engine.load({ text: 'WEBVTT\n\n00:01.000 --> 00:02.000\nHi\n' }));
    expect(video.hasAttribute(HIDDEN)).toBe(false);
  });

  it('rejects a source with a track and a url', async () => {
    const { engine, track } = await setup();
    await expect(engine.load({ track, text: 'WEBVTT\n\n' })).rejects.toMatchObject({
      code: 'invalid-argument',
    });
  });

  it('really stops the browser from drawing the cues, and draws them again after', async () => {
    const container = makeContainer(320, 180);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    await loadSource(video);
    const track = video.addTextTrack('subtitles', 'Native', 'en');
    track.mode = 'showing';
    track.addCue(new VTTCue(1, 3, 'NATIVE CUE TEXT'));
    await seekTo(video, 2);
    const settleFrame = () => new Promise((resolve) => setTimeout(resolve, 400));
    const grab = async (): Promise<string> => {
      await settleFrame();
      const shot = await page.screenshot({ base64: true, element: container });
      return typeof shot === 'string' ? shot : (shot as { base64: string }).base64;
    };
    const drawn = await grab();
    const restore = hideNativeCues(video);
    const hidden = await grab();
    restore();
    const again = await grab();
    track.mode = 'disabled';
    const none = await grab();
    expect(hidden).not.toBe(drawn);
    expect(hidden).toBe(none);
    // the redraw of a native cue is not byte for byte the same file on every browser
    if (!canReadCanvas()) {
      expect(again).toBe(drawn);
      return;
    }
    const [drawnPixels, againPixels, nonePixels] = await Promise.all([
      decode(drawn),
      decode(again),
      decode(none),
    ]);
    expect(differing(againPixels, nonePixels), 'the cue is drawn again').toBeGreaterThan(150);
    expect(differing(againPixels, drawnPixels), 'the same picture as before').toBeLessThan(40);
  });
});

describe('the watcher of a live track', () => {
  it('copies nothing while the cues are the same, and sees an edit in place', () => {
    const video = document.createElement('video');
    const track = video.addTextTrack('subtitles', 'Live', 'en');
    track.mode = 'hidden';
    const cue = new VTTCue(1, 2, 'Before');
    track.addCue(cue);
    track.addCue(new VTTCue(3, 4, 'Other'));
    let changes = 0;
    const watcher = new LiveTrackWatcher(track, () => changes++);
    try {
      const copies = watcher.snapshots;
      track.dispatchEvent(new Event('cuechange'));
      track.dispatchEvent(new Event('cuechange'));
      expect(watcher.snapshots).toBe(copies);
      expect(changes).toBe(0);
      cue.text = 'After';
      track.dispatchEvent(new Event('cuechange'));
      expect(changes).toBe(1);
      expect(watcher.snapshots).toBe(copies + 1);
      cue.endTime = 2.5;
      track.dispatchEvent(new Event('cuechange'));
      expect(changes).toBe(2);
    } finally {
      watcher.destroy();
    }
  });
});
