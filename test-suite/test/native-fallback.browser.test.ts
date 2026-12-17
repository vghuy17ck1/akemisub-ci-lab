// M18: the browser's own cues where the overlay cannot be seen. Presentation states that need a
// device or a gesture are stubbed the way the video host tests do. No Safari here: the WebKit
// re-enable workaround is covered by a call-order test with a fake track.
import { SubtitleEngine, VideoHost } from '@akemisub/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { server } from 'vitest/browser';
import { captionCuesToNative } from '../../packages/core/dist/captions/native/caption-cues.js';
import {
  createNativeCue,
  type NativeCue,
} from '../../packages/core/dist/captions/native/native-cue.js';
import { NativeCueFallback } from '../../packages/core/dist/captions/native/native-fallback.js';
import { parseCaptions } from '../../packages/core/dist/captions/parse-stream.js';
import {
  canLoadTestVideo,
  cleanup,
  engines,
  hosts,
  loadSource,
  makeContainer,
  makeVideo,
  onCleanup,
  SYNC_SCRIPT,
  seekTo,
  supported,
} from '../src/video-fixture.ts';

// The tests that play the video are skipped in WebKit when it never loads there. Other browsers fail.
beforeEach(async (context) => {
  if (server.browser === 'webkit' && !(await canLoadTestVideo())) context.skip();
});

afterEach(cleanup);

const HIDING = 'data-akemisub-cues';

function stub(target: object, name: string, value: unknown): () => void {
  const had = Object.getOwnPropertyDescriptor(target, name);
  Object.defineProperty(target, name, { configurable: true, get: () => value });
  return () => {
    if (had) Object.defineProperty(target, name, had);
    else Reflect.deleteProperty(target, name);
  };
}

// iOS native fullscreen, reported the way Safari does
function enterNative(video: HTMLVideoElement): void {
  const undo = stub(video, 'webkitPresentationMode', 'fullscreen');
  onCleanup(undo);
  video.dispatchEvent(new Event('webkitpresentationmodechanged'));
}

function leaveNative(video: HTMLVideoElement): void {
  stub(video, 'webkitPresentationMode', 'inline');
  video.dispatchEvent(new Event('webkitpresentationmodechanged'));
}

async function setup(source = true) {
  const container = makeContainer(640, 360);
  const video = makeVideo(container, 'inset:0;width:100%;height:100%');
  if (source) await loadSource(video);
  const host = VideoHost.create({ video, container });
  hosts.push(host);
  return { container, video, host };
}

const cue = (
  start: number,
  end: number,
  text: string,
  extra: Partial<NativeCue> = {},
): NativeCue => ({
  ...createNativeCue(start, end, text),
  ...extra,
});

const count = (track: TextTrack | null) => track?.cues?.length ?? 0;
const firstCue = (track: TextTrack) => track.cues?.[0] as VTTCue;
const textTracks = (video: HTMLVideoElement) => Array.from(video.textTracks);

describe('native fallback, track made here', () => {
  it('fills a hidden track while selected, shows it in native, and hides it again', async () => {
    const { video, host } = await setup();
    const fallback = new NativeCueFallback(host);
    expect(textTracks(video)).toHaveLength(0);
    fallback.setCues([cue(0, 1, 'One'), cue(1, 2, 'Two')]);
    const track = fallback.nativeTrack as TextTrack;
    expect(textTracks(video)).toEqual([track]);
    expect(track.kind).toBe('subtitles');
    expect(video.querySelector('track')).toBeNull();
    expect(track.mode).toBe('hidden');
    expect(count(track)).toBe(2);
    expect(fallback.active).toBe(false);

    const modes: string[] = [];
    const sizes: number[] = [];
    const seen = new Set<string>();
    video.textTracks.addEventListener('change', () => {
      modes.push(track.mode);
      sizes.push(count(track));
    });
    enterNative(video);
    // one mode change, with the cues already there
    expect(track.mode).toBe('showing');
    expect(count(track)).toBe(2);
    expect(fallback.active).toBe(true);
    await expect.poll(() => modes.length).toBeGreaterThan(0);
    expect(new Set(modes)).toEqual(new Set(['showing']));
    expect(new Set(sizes)).toEqual(new Set([2]));
    for (const c of Array.from(track.cues ?? [])) seen.add((c as VTTCue).text);
    expect(seen).toEqual(new Set(['One', 'Two']));
    // the browser lists the cue of the video time as active
    await seekTo(video, 0.2);
    await expect
      .poll(() => Array.from(track.activeCues ?? []).map((c) => (c as VTTCue).text))
      .toEqual(['One']);

    leaveNative(video);
    expect(track.mode).toBe('hidden');
    expect(count(track)).toBe(2);
    expect(fallback.active).toBe(false);
    fallback.destroy();
  });

  it('is empty and disabled without a selection, and reuses the one track for every selection', async () => {
    const { video, host } = await setup(false);
    const fallback = new NativeCueFallback(host);
    fallback.setCues([cue(0, 1, 'A')]);
    const track = fallback.nativeTrack as TextTrack;
    fallback.setCues(null);
    expect(track.mode).toBe('disabled');
    expect(count(track)).toBe(0);
    fallback.setCues([cue(0, 1, 'B'), cue(0, 1, 'C')]);
    expect(fallback.nativeTrack).toBe(track);
    expect(track.mode).toBe('hidden');
    expect(count(track)).toBe(2);
    expect(textTracks(video)).toHaveLength(1);
    // a second fallback on the same video (an engine restart) takes the same track
    fallback.destroy();
    expect(track.mode).toBe('disabled');
    expect(count(track)).toBe(0);
    const again = new NativeCueFallback(host);
    again.setCues([cue(0, 1, 'D')]);
    expect(again.nativeTrack).toBe(track);
    expect(textTracks(video)).toHaveLength(1);
    expect(count(track)).toBe(1);
    again.destroy();
    expect(track.mode).toBe('disabled');
    expect(count(track)).toBe(0);
  });

  it('copies the cue settings and the language of the cue', async () => {
    const { host } = await setup(false);
    const fallback = new NativeCueFallback(host);
    fallback.setCues([
      cue(0, 1, 'Top', {
        line: 0,
        snapToLines: true,
        align: 'left',
        position: 30,
        positionAlign: 'line-left',
        size: 60,
        vertical: 'rl',
      }),
    ]);
    const first = fallback.nativeTrack?.cues?.[0] as VTTCue;
    expect(first.line).toBe(0);
    expect(first.align).toBe('left');
    expect(first.position).toBe(30);
    expect(first.size).toBe(60);
    expect(first.vertical).toBe('rl');
    fallback.destroy();
  });

  it('counts a cue the browser refuses, and keeps the others', async () => {
    const { host } = await setup(false);
    const fallback = new NativeCueFallback(host);
    fallback.setCues([cue(0, 1, 'ok'), cue(0, 1, 'bad', { size: 150 }), cue(0, 1, 'ok too')]);
    expect(fallback.rejected).toBe(1);
    expect(count(fallback.nativeTrack)).toBe(2);
    fallback.destroy();
  });

  it('puts a region cue in a VTTRegion where the browser has it, and places it by anchors where not', async () => {
    const { host } = await setup(false);
    const fallback = new NativeCueFallback(host);
    const parsed = parseCaptions(
      'WEBVTT\n\nREGION\nid:r\nwidth:40%\nlines:3\nregionanchor:0%,100%\nviewportanchor:10%,90%\n\n00:00.000 --> 00:01.000 region:r\nHi',
    );
    const hasRegion = typeof (globalThis as { VTTRegion?: unknown }).VTTRegion === 'function';
    fallback.setCues(captionCuesToNative(parsed.cues, hasRegion));
    const first = fallback.nativeTrack?.cues?.[0] as VTTCue;
    if (hasRegion) {
      expect(first.region?.id).toBe('r');
      expect(first.region?.width).toBe(40);
    } else {
      expect(first.region ?? null).toBeNull();
      expect(first.snapToLines).toBe(false);
      expect(first.line).toBe(90);
      expect(first.size).toBe(40);
    }
    fallback.destroy();
  });
});

describe('native fallback, track given by the player', () => {
  it('keeps the mode, writes cues only in native, and takes them off on the way out', async () => {
    const { video, host } = await setup();
    const track = video.addTextTrack('subtitles', 'Player', 'en');
    track.mode = 'showing';
    const fallback = new NativeCueFallback(host, { track });
    fallback.setCues([cue(0, 1, 'One'), cue(1, 2, 'Two')]);
    // inline: the overlay shows the text, so the native one is hidden and the track stays empty
    expect(count(track)).toBe(0);
    expect(track.mode).toBe('showing');
    expect(video.hasAttribute(HIDING)).toBe(true);

    enterNative(video);
    expect(count(track)).toBe(2);
    expect(track.mode).toBe('showing');
    expect(video.hasAttribute(HIDING)).toBe(false);
    expect(fallback.active).toBe(true);

    leaveNative(video);
    expect(count(track)).toBe(0);
    expect(track.mode).toBe('showing');
    expect(video.hasAttribute(HIDING)).toBe(true);
    fallback.destroy();
    expect(video.hasAttribute(HIDING)).toBe(false);
    expect(track.mode).toBe('showing');
  });

  it('writes nothing while the track is disabled, and starts when the player turns it on', async () => {
    const { video, host } = await setup();
    const track = video.addTextTrack('subtitles', 'Player', 'en');
    track.mode = 'disabled';
    const fallback = new NativeCueFallback(host, { track });
    fallback.setCues([cue(0, 1, 'One')]);
    enterNative(video);
    expect(count(track)).toBe(0);
    expect(track.mode).toBe('disabled');
    expect(fallback.active).toBe(false);
    track.mode = 'showing';
    await expect.poll(() => count(track)).toBe(1);
    expect(fallback.active).toBe(true);
    fallback.destroy();
  });
});

describe('native fallback time offset', () => {
  const activeTexts = (track: TextTrack) =>
    Array.from(track.activeCues ?? []).map((c) => (c as VTTCue).text);

  it('moves the cues like the overlay: positive shows them earlier, and a change rebuilds them', async () => {
    const { video, host } = await setup();
    const fallback = new NativeCueFallback(host);
    fallback.setTimeOffset(1000);
    fallback.setCues([cue(2, 3, 'Late')]);
    const track = fallback.nativeTrack as TextTrack;
    // offset +1 s: the cue of the script at 2 s shows at video time 1 s
    const first = track.cues?.[0] as VTTCue;
    expect([first.startTime, first.endTime]).toEqual([1, 2]);
    await seekTo(video, 1.2);
    await expect.poll(() => activeTexts(track)).toEqual(['Late']);

    fallback.setTimeOffset(0);
    expect(count(track)).toBe(1);
    expect([firstCue(track).startTime, firstCue(track).endTime]).toEqual([2, 3]);
    await expect.poll(() => activeTexts(track)).toEqual([]);
    await seekTo(video, 2.2);
    await expect.poll(() => activeTexts(track)).toEqual(['Late']);

    fallback.setTimeOffset(-1000);
    expect(firstCue(track).startTime).toBe(3);
    await seekTo(video, 3.2);
    await expect.poll(() => activeTexts(track)).toEqual(['Late']);
    fallback.destroy();
  });

  it('drives the window with the mapped time', async () => {
    const { video, host } = await setup();
    const fallback = new NativeCueFallback(host, { behindSeconds: 0.2, aheadSeconds: 0.5 });
    // script times 100 s later than the video: only an offset of 100 s brings them into the window
    fallback.setCues([cue(100, 101, 'far'), cue(100.2, 101, 'near')]);
    expect(fallback.heldCount).toBe(0);
    fallback.setTimeOffset(100_000);
    await expect.poll(() => fallback.heldCount).toBe(2);
    expect(video.currentTime).toBe(0);
    fallback.destroy();
  });
});

describe('native fallback window', () => {
  it('holds only the cues around the time and follows seeks', async () => {
    const { video, host } = await setup();
    const cues: NativeCue[] = [];
    for (let i = 0; i < 5000; i++) cues.push(cue(i * 0.0008, i * 0.0008 + 0.01, `c${i}`));
    const fallback = new NativeCueFallback(host, {
      behindSeconds: 0.2,
      aheadSeconds: 0.5,
      batchSize: 100,
    });
    fallback.setCues(cues);
    const track = fallback.nativeTrack as TextTrack;
    let largest = 0;
    const watch = setInterval(() => {
      largest = Math.max(largest, count(track));
    }, 1);
    // 4 s of cues, window of 0.7 s, so a little over 800 cues at most
    await expect.poll(() => fallback.heldCount).toBeGreaterThan(300);
    expect(fallback.heldCount).toBeLessThan(900);
    await seekTo(video, 3);
    await expect
      .poll(() => Array.from(track.cues ?? []).some((c) => (c as VTTCue).text === 'c3700'))
      .toBe(true);
    const texts = Array.from(track.cues ?? []).map((c) => (c as VTTCue).text);
    expect(texts).not.toContain('c10');
    expect(texts).toHaveLength(new Set(texts).size);
    clearInterval(watch);
    expect(largest).toBeLessThan(900);
    fallback.destroy();
  });
});

// Safari only lists the cues of a track that was turned on again, so they are removed and added
// back. Recorded here with a track that logs its calls.
describe('re-adding cues when a track becomes visible', () => {
  it('removes and adds each cue after the mode changes to showing', async () => {
    const { video, host } = await setup(false);
    const fallback = new NativeCueFallback(host);
    fallback.setCues([cue(0, 1, 'One'), cue(1, 2, 'Two')]);
    const track = fallback.nativeTrack as TextTrack;
    const calls: string[] = [];
    const remove = track.removeCue.bind(track);
    const add = track.addCue.bind(track);
    track.removeCue = (c: TextTrackCue) => {
      calls.push(`remove ${(c as VTTCue).text}`);
      remove(c);
    };
    track.addCue = (c: TextTrackCue) => {
      calls.push(`add ${(c as VTTCue).text}`);
      add(c);
    };
    enterNative(video);
    expect(calls).toEqual(['remove One', 'add One', 'remove Two', 'add Two']);
    // leaving does not rewrite anything
    calls.length = 0;
    leaveNative(video);
    expect(calls).toEqual([]);
    fallback.destroy();
  });
});

describe.runIf(supported)('native fallback in the engine', () => {
  async function engineSetup(options: Record<string, unknown> = {}) {
    const { container, video, host } = await setup();
    const engine = await SubtitleEngine.create({ host, backend: 'canvas2d', ...options });
    engines.push(engine);
    const events: { active: boolean; cues: number; source: string; skipped: unknown }[] = [];
    engine.on('native-fallback', (e) => events.push(e));
    return { container, video, host, engine, events };
  }

  it('converts an ASS track when native first needs it, and keeps the cues', async () => {
    const { video, engine, events } = await engineSetup();
    const ass = await engine.load({
      text: `${SYNC_SCRIPT}Dialogue: 0,0:00:00.00,0:00:01.00,Default,,0,0,0,,{\\pos(5,5)}Sign\n`,
    });
    await engine.select(ass);
    const track = textTracks(video)[0] as TextTrack;
    expect(track.mode).toBe('hidden');
    expect(count(track)).toBe(0);
    expect(events.at(-1)).toMatchObject({ cues: 0, active: false, skipped: null });

    enterNative(video);
    await expect.poll(() => events.at(-1)?.cues).toBe(3);
    expect(events.at(-1)).toMatchObject({
      active: true,
      source: 'own',
      skipped: { positioned: 1 },
    });
    expect(track.mode).toBe('showing');
    leaveNative(video);
    await expect.poll(() => events.at(-1)?.active).toBe(false);
    expect(track.mode).toBe('hidden');
    expect(count(track)).toBe(3);

    await engine.select(null);
    expect(track.mode).toBe('disabled');
    expect(count(track)).toBe(0);
    expect(events.at(-1)).toMatchObject({ cues: 0, active: false });
  });

  it('takes SRT and WebVTT cues too, and switches with the selection', async () => {
    const { video, engine, events } = await engineSetup();
    const srt = await engine.load({
      text: '1\n00:00:00,500 --> 00:00:01,000\nOne <font color="red">red</font>\n',
    });
    const ass = await engine.load({ text: SYNC_SCRIPT });
    await engine.select(srt);
    await expect.poll(() => events.at(-1)?.cues).toBe(1);
    expect(events.at(-1)?.skipped).toBeNull();
    const track = textTracks(video)[0] as TextTrack;
    const first = track.cues?.[0] as VTTCue;
    expect(first.text).toBe('One red');
    await engine.select(ass);
    expect(count(track)).toBe(0);
    enterNative(video);
    await expect.poll(() => count(track)).toBe(3);
    expect(textTracks(video)).toHaveLength(1);
  });

  it('keeps one track across engines and leaves it empty on destroy', async () => {
    const first = await engineSetup();
    const ass = await first.engine.load({ text: SYNC_SCRIPT });
    await first.engine.select(ass);
    enterNative(first.video);
    await expect.poll(() => first.events.at(-1)?.cues).toBe(3);
    const track = textTracks(first.video)[0] as TextTrack;
    first.engine.destroy();
    expect(track.mode).toBe('disabled');
    expect(count(track)).toBe(0);
    // a second engine on the same video, as after a restart of the player
    const second = await SubtitleEngine.create({ host: first.host, backend: 'canvas2d' });
    engines.push(second);
    const again = await second.load({ text: SYNC_SCRIPT });
    await second.select(again);
    await expect.poll(() => count(track)).toBe(3);
    expect(textTracks(first.video)).toHaveLength(1);
    second.destroy();
    second.destroy();
    expect(count(track)).toBe(0);
  });

  it('can be turned off, and takes a track of the player', async () => {
    const off = await engineSetup({ nativeFallback: false });
    const ass = await off.engine.load({ text: SYNC_SCRIPT });
    await off.engine.select(ass);
    expect(textTracks(off.video)).toHaveLength(0);
    enterNative(off.video);
    expect(textTracks(off.video)).toHaveLength(0);
    expect(off.events).toHaveLength(0);

    const { video, host } = await setup();
    const track = video.addTextTrack('subtitles', 'Player', 'en');
    track.mode = 'showing';
    const engine = await SubtitleEngine.create({
      host,
      backend: 'canvas2d',
      nativeFallback: { track },
    });
    engines.push(engine);
    const events: { source: string; active: boolean }[] = [];
    engine.on('native-fallback', (e) => events.push(e));
    await engine.select(await engine.load({ text: SYNC_SCRIPT }));
    await expect.poll(() => events.at(-1)?.source).toBe('provided');
    expect(textTracks(video)).toEqual([track]);
    expect(count(track)).toBe(0);
    enterNative(video);
    await expect.poll(() => count(track)).toBe(3);
    expect(track.mode).toBe('showing');
  });

  it('moves the cues to another track of the player', async () => {
    const { video, host } = await setup();
    const first = video.addTextTrack('subtitles', 'First', 'en');
    const second = video.addTextTrack('subtitles', 'Second', 'ja');
    first.mode = 'showing';
    const engine = await SubtitleEngine.create({
      host,
      backend: 'canvas2d',
      nativeFallback: { track: first },
    });
    engines.push(engine);
    await engine.select(await engine.load({ text: SYNC_SCRIPT }));
    enterNative(video);
    await expect.poll(() => count(first)).toBe(3);
    second.mode = 'showing';
    first.mode = 'disabled';
    engine.setNativeFallbackTrack(second);
    await expect.poll(() => count(second)).toBe(3);
    expect(count(first)).toBe(0);
    // no track of its own was made
    expect(textTracks(video)).toEqual([first, second]);
    // null goes back to a track of the engine
    engine.setNativeFallbackTrack(null);
    await expect.poll(() => textTracks(video).length).toBe(3);
    expect(count(second)).toBe(0);
  });

  it('follows timeOffset from the options and from setOptions', async () => {
    const { video, engine } = await engineSetup({ timeOffset: 1000 });
    await engine.select(await engine.load({ text: SYNC_SCRIPT }));
    enterNative(video);
    await expect.poll(() => textTracks(video).length).toBe(1);
    const track = textTracks(video)[0] as TextTrack;
    await expect.poll(() => count(track)).toBe(3);
    // the first event starts at 0.5 s in the script, so at -0.5 s on the video
    expect(firstCue(track).startTime).toBeCloseTo(-0.5, 5);
    await engine.setOptions({ timeOffset: 0 });
    await expect.poll(() => (track.cues?.[0] as VTTCue | undefined)?.startTime).toBeCloseTo(0.5, 5);
    expect(count(track)).toBe(3);
  });

  it('rejects a bad option', async () => {
    const { host } = await setup(false);
    await expect(
      SubtitleEngine.create({ host, backend: 'canvas2d', nativeFallback: { batchSize: 0 } }),
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(
      SubtitleEngine.create({ host, backend: 'canvas2d', nativeFallback: 'yes' as never }),
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });
});
