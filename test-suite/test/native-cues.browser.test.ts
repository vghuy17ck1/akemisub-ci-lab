// M15 step 4: native text tracks as a cue source, and the rule that hides the browser's own cues
// while the overlay is visible and lets them back where the overlay cannot be seen.
import { HIDE_ATTRIBUTE, NativeCueSource, VideoHost } from '@akemisub/core';
import { afterEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import {
  cleanup,
  hosts,
  loadSource,
  makeContainer,
  makeVideo,
  seekTo,
  supported,
} from '../src/video-fixture.ts';

afterEach(cleanup);

// A state the browser only gives with a gesture or a device
function stub(target: object, name: string, value: unknown): () => void {
  const had = Object.getOwnPropertyDescriptor(target, name);
  Object.defineProperty(target, name, { configurable: true, get: () => value });
  return () => {
    if (had) Object.defineProperty(target, name, had);
    else Reflect.deleteProperty(target, name);
  };
}

async function pixels(element: HTMLElement): Promise<Uint8ClampedArray> {
  const shot = await page.screenshot({ element, base64: true, save: false });
  const bytes = Uint8Array.from(atob(shot), (c) => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.drawImage(bitmap, 0, 0);
  return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
}

function differing(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let n = 0;
  for (let i = 0; i < a.length; i += 4) {
    const d =
      Math.abs((a[i] as number) - (b[i] as number)) +
      Math.abs((a[i + 1] as number) - (b[i + 1] as number)) +
      Math.abs((a[i + 2] as number) - (b[i + 2] as number));
    if (d > 48) n++;
  }
  return n;
}

const settleFrames = () => new Promise((r) => setTimeout(r, 250));

describe.runIf(supported)('native cue source', () => {
  it('reads the cues of a track, and only subtitles or captions', () => {
    const container = makeContainer(320, 180);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    const track = video.addTextTrack('subtitles', 'English', 'en');
    track.mode = 'disabled';
    track.addCue(new VTTCue(1, 2.5, 'One'));
    const second = new VTTCue(3, 4, 'Two');
    second.id = 'b';
    track.addCue(second);
    expect(track.mode).toBe('disabled');
    const source = NativeCueSource.create(track);
    // without a host the source only reads: the track is loaded but not drawn
    expect(track.mode).toBe('hidden');
    expect(source.read()).toEqual([
      { id: '', startMs: 1000, endMs: 2500, text: 'One' },
      { id: 'b', startMs: 3000, endMs: 4000, text: 'Two' },
    ]);
    track.addCue(new VTTCue(5, 6, 'Three'));
    expect(source.read()).toHaveLength(3);
    source.destroy();
    expect(track.mode).toBe('disabled');

    const metadata = video.addTextTrack('metadata');
    expect(() => NativeCueSource.create(metadata)).toThrowError(/subtitles or captions/);
  });

  it('reports a change of the active cues', async () => {
    const container = makeContainer(320, 180);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    await loadSource(video);
    const track = video.addTextTrack('subtitles', 'English', 'en');
    track.addCue(new VTTCue(0, 0.3, 'Now'));
    const source = NativeCueSource.create(track);
    let changes = 0;
    source.onChange(() => changes++);
    await seekTo(video, 0.1);
    await expect.poll(() => changes).toBeGreaterThan(0);
    source.destroy();
  });

  it('gives the track mode back on destroy and leaves other tracks alone', () => {
    const container = makeContainer(320, 180);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    const host = VideoHost.create({ video });
    hosts.push(host);
    const ours = video.addTextTrack('subtitles', 'Ours', 'ja');
    ours.mode = 'disabled';
    const theirs = video.addTextTrack('subtitles', 'Theirs', 'en');
    theirs.mode = 'showing';
    expect(host.textTracks()).toHaveLength(2);
    const source = NativeCueSource.create(ours, { host });
    expect(ours.mode).toBe('showing');
    expect(theirs.mode).toBe('showing');
    source.destroy();
    expect(ours.mode).toBe('disabled');
    expect(theirs.mode).toBe('showing');
  });

  it('tells the host when the tracks change', () => {
    const container = makeContainer(320, 180);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    const host = VideoHost.create({ video });
    hosts.push(host);
    let events = 0;
    host.on('tracks', () => events++);
    return expect
      .poll(() => {
        if (events === 0) video.addTextTrack('subtitles', 'x', 'en');
        return events;
      })
      .toBeGreaterThan(0);
  });
});

describe.runIf(supported)('hiding native cues', () => {
  it('follows overlayVisible, per video', () => {
    const container = makeContainer(320, 180);
    const video = makeVideo(container, 'inset:0;width:100%;height:50%');
    const other = makeVideo(container, 'inset:0;top:50%;width:100%;height:50%');
    const host = VideoHost.create({ video });
    hosts.push(host);
    expect(video.hasAttribute(HIDE_ATTRIBUTE)).toBe(false);
    const release = host.holdNativeCues();
    const second = host.holdNativeCues();
    expect(video.hasAttribute(HIDE_ATTRIBUTE)).toBe(true);
    expect(other.hasAttribute(HIDE_ATTRIBUTE)).toBe(false);

    // the overlay cannot be seen: the rule is removed so the browser shows the cues
    const undo = stub(document, 'fullscreenElement', video);
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(host.state.overlayVisible).toBe(false);
    expect(video.hasAttribute(HIDE_ATTRIBUTE)).toBe(false);
    undo();
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(video.hasAttribute(HIDE_ATTRIBUTE)).toBe(true);

    release();
    expect(video.hasAttribute(HIDE_ATTRIBUTE)).toBe(true);
    second();
    expect(video.hasAttribute(HIDE_ATTRIBUTE)).toBe(false);
  });

  it('removes the rule when the host is destroyed', () => {
    const container = makeContainer(320, 180);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    const host = VideoHost.create({ video });
    host.holdNativeCues();
    expect(video.hasAttribute(HIDE_ATTRIBUTE)).toBe(true);
    host.destroy();
    expect(video.hasAttribute(HIDE_ATTRIBUTE)).toBe(false);
  });

  it('shows the browser cues again where the overlay is not visible', {
    timeout: 40_000,
  }, async () => {
    const container = makeContainer(320, 180);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    await loadSource(video);
    await seekTo(video, 0.5);
    const host = VideoHost.create({ video });
    hosts.push(host);
    await settleFrames();
    const bare = await pixels(container);

    const track = video.addTextTrack('subtitles', 'English', 'en');
    const source = NativeCueSource.create(track, { host });
    track.addCue(new VTTCue(0, 4, 'HELLO NATIVE CUES'));
    await settleFrames();
    // overlay visible: the cue is in the track and showing, but hidden by the rule
    expect(video.hasAttribute(HIDE_ATTRIBUTE)).toBe(true);
    const hidden = await pixels(container);
    expect(differing(bare, hidden), 'hidden while the overlay shows').toBeLessThan(40);

    // native fullscreen or PiP: the overlay is gone, so the cue must come back
    const undo = stub(document, 'fullscreenElement', video);
    document.dispatchEvent(new Event('fullscreenchange'));
    await settleFrames();
    expect(video.hasAttribute(HIDE_ATTRIBUTE)).toBe(false);
    const shown = await pixels(container);
    expect(differing(bare, shown), 'the native cue is drawn').toBeGreaterThan(150);

    // the overlay is back: hidden again, never both
    undo();
    document.dispatchEvent(new Event('fullscreenchange'));
    await settleFrames();
    const again = await pixels(container);
    source.destroy();
    await settleFrames();
    // Chromium can paint the first frames in another shade, so compare with a late frame
    const bareLate = await pixels(container);
    expect(differing(bareLate, again), 'hidden again').toBeLessThan(40);
  });
});
