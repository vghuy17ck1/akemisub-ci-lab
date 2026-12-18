// M17 step 6: SRT and WebVTT tracks through the engine, shown by the caption renderer.
import { SubtitleEngine, VideoHost } from '@akemisub/core';
import { afterEach, describe, expect, it } from 'vitest';
import { commands } from 'vitest/browser';
import {
  cleanup,
  engines,
  hosts,
  loadSource,
  makeContainer,
  makeVideo,
  SYNC_SCRIPT,
  seekTo,
  startEngine,
  supported,
} from '../src/video-fixture.ts';

afterEach(cleanup);

const SRT = '1\n00:00:00,500 --> 00:00:01,000\nOne\n\n2\n00:00:01,500 --> 00:00:02,000\nTwo\n';
const VTT = 'WEBVTT\n\n00:00.500 --> 00:01.000\nOne\n\n00:01.500 --> 00:02.000\nTwo\n';

async function setup() {
  const container = makeContainer(640, 360);
  const video = makeVideo(container, 'inset:0;width:100%;height:100%');
  await loadSource(video);
  const engine = await SubtitleEngine.create({ video, container, backend: 'canvas2d' });
  engines.push(engine);
  return { container, video, engine };
}

const overlay = (container: HTMLElement) =>
  container.querySelector('[data-akemisub-captions]') as HTMLElement | null;

const textOf = (container: HTMLElement) =>
  overlay(container)?.shadowRoot?.querySelector('[data-part="cue"]')?.textContent ?? '';

describe.runIf(supported)('SRT and WebVTT tracks in the engine', () => {
  it('loads SRT and WebVTT text and shows the cues of the video time', async () => {
    const { container, video, engine } = await setup();
    const srt = await engine.load({ text: SRT });
    expect(srt).toMatchObject({ type: 'srt', events: 2 });
    const vtt = await engine.load({ text: VTT });
    expect(vtt).toMatchObject({ type: 'vtt', events: 2 });
    expect(overlay(container)).toBeNull();
    await engine.select(srt);
    expect(engine.selected).toEqual(srt);
    expect(overlay(container)).not.toBeNull();
    await seekTo(video, 0.75);
    await expect.poll(() => textOf(container)).toBe('One');
    await seekTo(video, 1.25);
    await expect.poll(() => textOf(container)).toBe('');
    await engine.select(vtt);
    await seekTo(video, 1.75);
    await expect.poll(() => textOf(container)).toBe('Two');
    expect(container.querySelectorAll('[data-akemisub-captions]')).toHaveLength(1);
    await engine.select(null);
    expect(overlay(container)).toBeNull();
  });

  it('loads from a URL and from bytes, by the type option or the content', async () => {
    const { container, video, engine } = await setup();
    const url = URL.createObjectURL(new Blob([VTT], { type: 'text/vtt' }));
    try {
      const fromUrl = await engine.load({ url, type: 'vtt', lang: 'ja' });
      expect(fromUrl).toMatchObject({ type: 'vtt', events: 2, language: 'ja' });
      await engine.select(fromUrl);
      expect(overlay(container)?.lang).toBe('ja');
    } finally {
      URL.revokeObjectURL(url);
    }
    const fromBytes = await engine.load({ data: new TextEncoder().encode(SRT) });
    expect(fromBytes.type).toBe('srt');
    await engine.select(fromBytes);
    await seekTo(video, 0.75);
    await expect.poll(() => textOf(container)).toBe('One');
  });

  it('shows one kind at a time: the worker for ASS, the renderer for captions', async () => {
    const { container, video, engine } = await setup();
    const ass = await engine.load({ text: SYNC_SCRIPT });
    const srt = await engine.load({ text: SRT });
    await engine.select(ass);
    await seekTo(video, 0.75);
    await expect.poll(() => engine.stats().activeEvents).toBe(1);
    expect(overlay(container)).toBeNull();
    await engine.select(srt);
    const requested = engine.stats().framesRequested;
    await seekTo(video, 1.75);
    await expect.poll(() => textOf(container)).toBe('Two');
    // the worker is idle while captions show
    expect(engine.stats().framesRequested).toBe(requested);
    await engine.select(ass);
    expect(overlay(container)).toBeNull();
    await seekTo(video, 2.75);
    await expect.poll(() => engine.stats().activeEvents).toBe(1);
  });

  it('sends the look of the viewer to the captions', async () => {
    const from = performance.now();
    const lines: string[] = [];
    const note = (text: string) => lines.push(`${Math.round(performance.now() - from)} ms  ${text}`);
    const save = () => commands.writeFile('test-suite/results/z-captions-34.txt', `${lines.join('\n')}\n`);
    let video: HTMLVideoElement | undefined;
    let engine: SubtitleEngine | undefined;
    const state = () =>
      video
        ? `readyState=${video.readyState} network=${video.networkState} time=${video.currentTime} seeking=${video.seeking} paused=${video.paused} error=${video.error?.code ?? 'none'} buffered=${video.buffered.length ? video.buffered.end(0) : '-'} seekable=${video.seekable.length ? video.seekable.end(0) : '-'}`
        : 'no video';
    const watchdog = setTimeout(() => {
      note(`STILL RUNNING: ${state()} engine=${engine ? 'made' : 'none'}`);
      void save();
    }, 10_000);
    try {
      const container = makeContainer(640, 360);
      video = makeVideo(container, 'inset:0;width:100%;height:100%');
      for (const type of ['loadstart', 'loadedmetadata', 'loadeddata', 'canplay', 'seeking', 'seeked', 'waiting', 'stalled', 'suspend', 'error', 'emptied', 'abort']) {
        video.addEventListener(type, () => note(`video ${type} ${state()}`));
      }
      note('loadSource');
      await loadSource(video);
      note('create');
      engine = await SubtitleEngine.create({ video, container, backend: 'canvas2d' });
      engines.push(engine);
      note('setUserStyle');
      engine.setUserStyle({ color: 'rgb(0, 0, 255)' });
      note('load');
      const track = await engine.load({ text: VTT });
      note('select');
      await engine.select(track);
      note(`seek ${state()}`);
      await seekTo(video, 0.75);
      note(`poll ${state()}`);
      await expect.poll(() => textOf(container)).toBe('One');
      const cue = () =>
        overlay(container)?.shadowRoot?.querySelector('[data-part="cue"]') as HTMLElement;
      note('style 1');
      expect(getComputedStyle(cue()).color).toBe('rgb(0, 0, 255)');
      engine.setUserStyle({ color: 'rgb(255, 0, 0)', fontScale: 2 });
      expect(getComputedStyle(cue()).color).toBe('rgb(255, 0, 0)');
      note('setOptions');
      await engine.setOptions({ userStyle: { color: 'rgb(0, 128, 0)' } });
      note('style 2');
      expect(getComputedStyle(cue()).color).toBe('rgb(0, 128, 0)');
      expect(() => engine?.setUserStyle({ opacity: 3 })).toThrow(/opacity/);
      expect(getComputedStyle(cue()).color).toBe('rgb(0, 128, 0)');
      note('done');
    } catch (error) {
      note(`failed: ${String(error)}`);
      throw error;
    } finally {
      clearTimeout(watchdog);
      await save();
    }
  });

  it('reports parse problems as error events and still shows the good cues', async () => {
    const { container, video, engine } = await setup();
    const errors: string[] = [];
    engine.on('error', (e) => errors.push(e.error.code));
    const track = await engine.load({
      text: 'WEBVTT\n\n00:00.500 --> 00:01.000\nOne\n\n00:xx --> 00:02.000\nBad\n\n00:01.500 --> 00:02.000\nTwo\n',
      type: 'vtt',
    });
    expect(errors.length).toBeGreaterThan(0);
    expect(track.events).toBe(2);
    await engine.select(track);
    await seekTo(video, 0.75);
    await expect.poll(() => textOf(container)).toBe('One');
  });

  it('frees the overlay on unload and on destroy, and leaves a shared host running', async () => {
    const container = makeContainer(640, 360);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    await loadSource(video);
    const host = VideoHost.create({ video });
    hosts.push(host);
    const engine = await startEngine(video, container, SYNC_SCRIPT, { host });
    const track = await engine.load({ text: SRT });
    await engine.select(track);
    expect(overlay(container)).not.toBeNull();
    await engine.unload(track);
    expect(overlay(container)).toBeNull();
    expect(engine.selected).toBeNull();
    await engine.select(await engine.load({ text: VTT }));
    expect(overlay(container)).not.toBeNull();
    engine.destroy();
    expect(overlay(container)).toBeNull();
    expect(() => host.refresh()).not.toThrow();
  });

  it('takes the language of the page while the track has none', async () => {
    const container = makeContainer(640, 360);
    container.setAttribute('lang', 'fr');
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    await loadSource(video);
    const engine = await SubtitleEngine.create({ video, container, backend: 'canvas2d' });
    engines.push(engine);
    await engine.select(await engine.load({ text: VTT }));
    expect(overlay(container)?.lang).toBe('fr');
  });
});
