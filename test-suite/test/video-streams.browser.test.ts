// M15 step 5: native text tracks of hls.js and dash.js as a cue source, and the TTML layer of
// dash.js left alone. The frame-time checks of the same streams are in the sync project.
import { NativeCueSource, VideoHost } from '@akemisub/core';
import { afterEach, describe, expect, it } from 'vitest';
import { hlsSupported, openDash, openHls } from '../src/stream-players.ts';
import {
  cleanup,
  hosts,
  makeContainer,
  makeVideo,
  SYNC_SCRIPT,
  seekTo,
  settle,
  startEngine,
  supported,
} from '../src/video-fixture.ts';

afterEach(cleanup);

// The cues of SUBTITLES in the fixtures, as the player gives them to the browser
const EXPECTED_CUES = [
  { startMs: 500, endMs: 1000, text: 'Sync' },
  { startMs: 1500, endMs: 2000, text: 'Sync' },
  { startMs: 2500, endMs: 3000, text: 'Sync' },
];

const timesOf = (source: NativeCueSource) =>
  source.read().map(({ startMs, endMs, text }) => ({ startMs, endMs, text }));

function tracksSummary(video: HTMLVideoElement): string {
  return [...video.textTracks]
    .map((t) => `${t.kind}/${t.language}/${t.label}/${t.mode}/${t.cues?.length ?? 'null'}`)
    .join(' | ');
}

describe.runIf(supported && hlsSupported())('hls.js text tracks', () => {
  it('gives a native track whose cues the source reads', { timeout: 30_000 }, async () => {
    const container = makeContainer(320, 180);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    const hls = await openHls(video);
    const host = VideoHost.create({ video });
    hosts.push(host);
    expect(hls.subtitleTracks.map((t) => t.lang)).toEqual(['ja']);
    hls.subtitleTrack = 0;
    await expect
      .poll(() => host.textTracks().map((t) => t.language), { timeout: 10_000 })
      .toContain('ja');
    const track = host.textTracks().find((t) => t.language === 'ja') as TextTrack;
    const source = NativeCueSource.create(track);
    await expect
      .poll(() => timesOf(source), { timeout: 10_000, message: tracksSummary(video) })
      .toEqual(EXPECTED_CUES);
    // the browser says which cue is active after a seek
    await seekTo(video, 0.75);
    expect([...(track.activeCues ?? [])].map((c) => c.startTime)).toEqual([0.5]);
    await seekTo(video, 1.25);
    expect([...(track.activeCues ?? [])]).toHaveLength(0);
    source.destroy();
  });

  it('renders an ASS sidecar next to the stream and leaves the player tracks alone', {
    timeout: 30_000,
  }, async () => {
    const container = makeContainer(320, 180);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    const hls = await openHls(video);
    hls.subtitleTrack = 0;
    const engine = await startEngine(video, container, SYNC_SCRIPT);
    await seekTo(video, 0.75);
    await settle(engine);
    const modes = [...video.textTracks].map((t) => t.mode);
    await seekTo(video, 1.25);
    await settle(engine);
    expect(engine.stats().activeEvents).toBe(0);
    await seekTo(video, 0.75);
    await settle(engine);
    expect(engine.stats().activeEvents).toBe(1);
    // the engine did not select, hide or add anything
    expect([...video.textTracks].map((t) => t.mode)).toEqual(modes);
  });
});

describe.runIf(supported && 'MediaSource' in globalThis)('dash.js text tracks', () => {
  it('gives a native track whose cues the source reads', { timeout: 30_000 }, async () => {
    const container = makeContainer(320, 180);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    const player = await openDash(video);
    const host = VideoHost.create({ video });
    hosts.push(host);
    const texts = player.getTracksFor('text');
    const vtt = texts.findIndex((t) => t.lang === 'ja');
    expect(vtt, 'dash.js lists the VTT adaptation set').toBeGreaterThanOrEqual(0);
    player.enableText(true);
    player.setTextTrack(vtt);
    // dash.js fetches the text of a track once playback has started
    await video.play();
    await expect
      .poll(() => host.textTracks().map((t) => t.language), { timeout: 10_000 })
      .toContain('ja');
    const track = host.textTracks().find((t) => t.language === 'ja') as TextTrack;
    const source = NativeCueSource.create(track);
    await expect
      .poll(() => timesOf(source), { timeout: 10_000, message: tracksSummary(video) })
      .toEqual(EXPECTED_CUES);
    source.destroy();
  });

  it('leaves the TTML layer of dash.js alone', { timeout: 30_000 }, async () => {
    const container = makeContainer(320, 180);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    const ttml = document.createElement('div');
    ttml.style.cssText = 'position:absolute;inset:0;pointer-events:none';
    container.append(ttml);
    const player = await openDash(video, { ttmlDiv: ttml });
    const index = player.getTracksFor('text').findIndex((t) => t.lang === 'en');
    expect(index, 'dash.js lists the TTML adaptation set').toBeGreaterThanOrEqual(0);
    player.enableText(true);
    player.setTextTrack(index);
    await video.play();
    await expect
      .poll(() => [...video.textTracks].find((t) => t.language === 'en')?.cues?.length, {
        timeout: 10_000,
        message: tracksSummary(video),
      })
      .toBe(3);
    video.pause();
    await seekTo(video, 0.75);
    await expect
      .poll(() => ttml.textContent, { timeout: 10_000, message: tracksSummary(video) })
      .toContain('Sync');

    // our host, engine and cue hiding run on the same video
    const host = VideoHost.create({ video });
    hosts.push(host);
    const engine = await startEngine(video, container, SYNC_SCRIPT, { host });
    const release = host.holdNativeCues();
    await seekTo(video, 0.8);
    await seekTo(video, 0.75);
    const before = ttml.innerHTML;
    expect(ttml.textContent).toContain('Sync');
    expect(getComputedStyle(ttml).display).not.toBe('none');
    // the rule hides ::cue of the video only, so dash.js still shows its own div
    await seekTo(video, 2.75);
    await expect.poll(() => ttml.textContent, { timeout: 10_000 }).toContain('Sync');
    expect(ttml.parentElement).toBe(container);
    expect(ttml.innerHTML.length).toBeGreaterThan(0);
    expect(before.length).toBeGreaterThan(0);
    // the only element we marked is the video, and nothing of ours is inside the TTML layer
    expect([...container.querySelectorAll('[data-akemisub-cues]')]).toEqual([video]);
    expect(ttml.querySelector('[data-akemisub-cues], canvas')).toBeNull();
    release();
    engine.destroy();
  });
});
