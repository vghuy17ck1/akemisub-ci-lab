// M15 steps 2 and 3: the shared video host (size, frames, presentation, colors, language) and the
// engine on top of it.
import { FontManager, SubtitleEngine, VideoHost } from '@akemisub/core';
import { afterEach, describe, expect, it } from 'vitest';
import { gradeFrames, ReferenceRenderer, readCanvas } from '../src/browser-engine.ts';
import {
  cleanup,
  engines,
  hosts,
  lato,
  loadSource,
  makeContainer,
  makeVideo,
  SYNC_SCRIPT,
  seekTo,
  settle,
  startEngine,
  supported,
  tracker,
  WIDE_SCRIPT,
} from '../src/video-fixture.ts';

afterEach(cleanup);

describe.runIf(supported)('video host', () => {
  it('rejects bad options', () => {
    const container = makeContainer(100, 100);
    const video = makeVideo(container, 'inset:0');
    expect(() => VideoHost.create({ video, maxRenderHeight: 0 })).toThrowError(/maxRenderHeight/);
    expect(() => VideoHost.create({ video, targetFps: -1 })).toThrowError(/targetFps/);
    expect(() => VideoHost.create({ video: document.createElement('video') })).toThrowError(
      /container/,
    );
  });

  it('reports the rectangle and the video size, and tells when they change', async () => {
    const container = makeContainer(400, 300);
    const video = makeVideo(container, 'left:0;top:0;width:400px;height:300px');
    const host = VideoHost.create({ video });
    hosts.push(host);
    expect(host.state.storageWidth).toBe(0);
    expect(host.state.rect).toEqual({ x: 0, y: 0, width: 400, height: 300 });
    const storage: number[] = [];
    host.on('storage', (s) => storage.push(s.storageWidth, s.storageHeight));
    await loadSource(video);
    expect(storage).toEqual([320, 180]);
    expect(host.state.rect.height).toBe(225);
    const sizes: number[] = [];
    host.on('rect', (s) => sizes.push(s.rect.width));
    container.style.width = '200px';
    video.style.width = '200px';
    await expect.poll(() => sizes.at(-1)).toBe(200);
  });

  it('keeps running when an engine that was given it is destroyed', async () => {
    const container = makeContainer(320, 180);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    await loadSource(video);
    const host = VideoHost.create({ video });
    hosts.push(host);
    const engine = await startEngine(video, container, SYNC_SCRIPT, { host });
    engine.destroy();
    const times: number[] = [];
    host.onFrame((ms) => times.push(ms));
    await seekTo(video, 1.25);
    expect(times.at(-1)).toBe(1250);
    expect(container.querySelectorAll('canvas')).toHaveLength(0);
  });

  it('limits the reports with targetFps while playing', async () => {
    const container = makeContainer(320, 180);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    await loadSource(video);
    const host = VideoHost.create({ video, targetFps: 6 });
    hosts.push(host);
    const times: number[] = [];
    host.onFrame((ms) => times.push(ms));
    await video.play();
    await new Promise((r) => setTimeout(r, 1500));
    video.pause();
    // the play and playing events report the exact time, and so does the pause
    const playing = [...new Set(times.slice(0, -1))].slice(1);
    expect(playing.length).toBeGreaterThan(3);
    // 24 fps video, one report in four at most
    expect(playing.length).toBeLessThanOrEqual(Math.ceil((1.6 * 6) / 1) + 2);
  });
});

describe.runIf(supported)('engine storage size', () => {
  it('lays out with the video size when it becomes known after the track was loaded', async () => {
    const container = makeContainer(640, 180);
    const video = makeVideo(container, 'left:0;top:0;width:640px;height:180px;object-fit:fill');
    const engine = await startEngine(video, container, WIDE_SCRIPT);
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;
    const fonts = await FontManager.create({ defaultFamily: 'Lato' });
    await fonts.addFonts([{ name: 'Lato', data: await lato() }]);
    const frameAt = (storageWidth: number, timeMs: number) =>
      new ReferenceRenderer({
        fonts,
        script: WIDE_SCRIPT,
        width: 640,
        height: 180,
        storageWidth,
        storageHeight: 180,
      }).frame(timeMs);

    // no video size yet: the frame is the size of the video
    await settle(engine);
    const before = readCanvas(canvas);
    expect(gradeFrames(before, await frameAt(640, 0)).grade).toBe('SAME');

    // the video is 320x180 shown over 640x180, so the text is laid out for that
    await loadSource(video);
    await seekTo(video, 0.1);
    await settle(engine);
    const after = readCanvas(canvas);
    expect(gradeFrames(after, await frameAt(320, 100)).grade).toBe('SAME');
    expect(gradeFrames(after, before).grade).not.toBe('SAME');
  });
});

// The matrices the renderer converts script colors for; must stay in step with colorSpaceOf
const YUV_MATRICES = ['bt709', 'smpte170m', 'bt470bg', 'bt2020-ncl'];

// The matrix the browser reports for a frame of the video, null when it does not say.
async function browserMatrix(video: HTMLVideoElement): Promise<string | null> {
  if (typeof VideoFrame !== 'function') return null;
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 50));
    try {
      const frame = new VideoFrame(video);
      const { matrix } = frame.colorSpace;
      frame.close();
      return matrix ?? null;
    } catch {
      // no frame is ready yet
    }
  }
  return null;
}

// Overrides a property the browser would set, for a state that needs a user gesture or a device.
function stub(target: object, name: string, value: unknown): () => void {
  const had = Object.getOwnPropertyDescriptor(target, name);
  Object.defineProperty(target, name, { configurable: true, get: () => value });
  return () => {
    if (had) Object.defineProperty(target, name, had);
    else Reflect.deleteProperty(target, name);
  };
}

describe.runIf(supported)('presentation state', () => {
  it('follows fullscreen, native players and remote playback', () => {
    const container = makeContainer(320, 180);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    const host = VideoHost.create({ video });
    hosts.push(host);
    expect(host.state.presentation).toBe('inline');
    expect(host.state.overlayVisible).toBe(true);
    const seen: string[] = [];
    host.on('presentation', (s) => seen.push(`${s.presentation}:${s.overlayVisible}`));

    // an element with the container inside is fullscreen: the overlay is on screen
    let undo = stub(document, 'fullscreenElement', container);
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(host.state.presentation).toBe('fullscreen');
    expect(host.state.overlayVisible).toBe(true);
    undo();

    // the video element itself is fullscreen: only the video is shown
    undo = stub(document, 'fullscreenElement', video);
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(host.state.presentation).toBe('native-fullscreen');
    expect(host.state.overlayVisible).toBe(false);
    undo();
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(host.state.presentation).toBe('inline');

    // iOS presentation modes
    undo = stub(video, 'webkitPresentationMode', 'picture-in-picture');
    video.dispatchEvent(new Event('webkitpresentationmodechanged'));
    expect(host.state.presentation).toBe('pip');
    undo();
    undo = stub(video, 'webkitPresentationMode', 'fullscreen');
    video.dispatchEvent(new Event('webkitpresentationmodechanged'));
    expect(host.state.presentation).toBe('native-fullscreen');
    undo();
    video.dispatchEvent(new Event('webkitpresentationmodechanged'));

    // AirPlay
    undo = stub(video, 'webkitCurrentPlaybackTargetIsWireless', true);
    video.dispatchEvent(new Event('webkitcurrentplaybacktargetiswirelesschanged'));
    expect(host.state.presentation).toBe('airplay');
    expect(host.state.overlayVisible).toBe(false);
    undo();
    video.dispatchEvent(new Event('webkitcurrentplaybacktargetiswirelesschanged'));
    expect(host.state.presentation).toBe('inline');
    expect(host.state.overlayVisible).toBe(true);

    expect(seen).toEqual([
      'fullscreen:true',
      'native-fullscreen:false',
      'inline:true',
      'pip:false',
      'native-fullscreen:false',
      'inline:true',
      'airplay:false',
      'inline:true',
    ]);
  });

  it('stops listening when the host is destroyed', () => {
    const container = makeContainer(320, 180);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    const host = VideoHost.create({ video });
    const seen: string[] = [];
    host.on('presentation', (s) => seen.push(s.presentation));
    host.destroy();
    const undo = stub(document, 'fullscreenElement', video);
    document.dispatchEvent(new Event('fullscreenchange'));
    undo();
    expect(seen).toEqual([]);
  });
});

describe.runIf(supported)('video colors', () => {
  it('reads the decoded colors once per source and clears them for a new one', async () => {
    const container = makeContainer(320, 180);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    const host = VideoHost.create({ video });
    hosts.push(host);
    expect(host.state.colorMatrix).toBeNull();
    const events: (string | null)[] = [];
    host.on('color', (s) => events.push(s.colorMatrix));
    await loadSource(video);
    const told = await browserMatrix(video);
    await expect.poll(() => host.state.color.matrix).toBe(told);
    if (told === null || !YUV_MATRICES.includes(told)) {
      // the browser does not tell, or the frame is RGB: the renderer leaves colors alone
      expect(host.state.colorMatrix).toBeNull();
      return;
    }
    expect(host.state.colorMatrix).toMatch(/^BT\.(601|709|2020) (TV|PC)$/);
    expect(events).toHaveLength(1);
    video.removeAttribute('src');
    video.load();
    await expect.poll(() => host.state.colorMatrix).toBeNull();
    expect(events).toHaveLength(2);
  });
});

// The messages the page sends to the worker, to see what the engine told it.
function spyWorkers() {
  const sent: { type: string; update?: Record<string, unknown>; init?: Record<string, unknown> }[] =
    [];
  const create = () => {
    const worker = tracker.create();
    const post = worker.postMessage.bind(worker);
    worker.postMessage = (message, transfer) => {
      sent.push(message as (typeof sent)[number]);
      post(message, transfer);
    };
    return worker;
  };
  return { sent, create };
}

// What the engine sent for one setting, in the init message and in later updates.
function sentSetting(
  sent: ReturnType<typeof spyWorkers>['sent'],
  pick: (body: Record<string, unknown>) => unknown,
): unknown[] {
  const values: unknown[] = [];
  for (const message of sent) {
    const body = message.type === 'settings' ? message.update : message.init;
    const value =
      body && (message.type === 'settings' || message.type === 'init') ? pick(body) : undefined;
    if (value !== undefined) values.push(value);
  }
  return values;
}

const languageOf = (body: Record<string, unknown>) =>
  (body['renderer'] as { language?: string } | undefined)?.language;
const colorOf = (body: Record<string, unknown>) => body['colorMatrix'];

describe.runIf(supported)('engine with the colors and the language of the host', () => {
  it('reports the page and track language but never gives it to the ASS renderer', async () => {
    const container = makeContainer(320, 180);
    container.lang = 'en';
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    await loadSource(video);
    const host = VideoHost.create({ video });
    hosts.push(host);
    const spy = spyWorkers();
    const engine = await SubtitleEngine.create({
      host,
      createWorker: spy.create,
      backend: 'canvas2d',
      defaultFamily: 'Lato',
    });
    engines.push(engine);
    await engine.select(await engine.load({ text: SYNC_SCRIPT }));
    // an explicit language turns off the script header and the per-event detection
    expect(host.state.language).toBe('en');
    video.addTextTrack('subtitles', 'Japanese', 'ja-JP').mode = 'showing';
    await expect.poll(() => host.state.languageTag).toBe('ja-JP');
    expect(host.state.language).toBe('ja');
    await new Promise((r) => setTimeout(r, 200));
    expect(sentSetting(spy.sent, languageOf)).toEqual([]);
    expect(
      spy.sent.some((m) =>
        JSON.stringify(m, (_k, v) => (v instanceof ArrayBuffer ? 0 : v)).includes('"language"'),
      ),
    ).toBe(false);
  });

  it('keeps the full tag of the page language', () => {
    const container = makeContainer(320, 180);
    container.lang = 'zh-Hant';
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    const host = VideoHost.create({ video });
    hosts.push(host);
    expect(host.state.language).toBe('zh');
    expect(host.state.languageTag).toBe('zh-Hant');
  });

  it('leaves the language to the app when it set one', async () => {
    const container = makeContainer(320, 180);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    await loadSource(video);
    const spy = spyWorkers();
    const engine = await SubtitleEngine.create({
      video,
      container,
      createWorker: spy.create,
      backend: 'canvas2d',
      language: 'ko',
    });
    engines.push(engine);
    video.addTextTrack('subtitles', 'Japanese', 'ja').mode = 'showing';
    await new Promise((r) => setTimeout(r, 200));
    expect(sentSetting(spy.sent, languageOf)).toEqual(['ko']);
  });

  it('sends the colors of the video, and nothing when the app set colorMatrix', async () => {
    const container = makeContainer(320, 180);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    const spy = spyWorkers();
    const engine = await SubtitleEngine.create({
      video,
      container,
      createWorker: spy.create,
      backend: 'canvas2d',
    });
    engines.push(engine);
    await loadSource(video);
    const told = await browserMatrix(video);
    if (told !== null && YUV_MATRICES.includes(told)) {
      await expect.poll(() => sentSetting(spy.sent, colorOf).length).toBeGreaterThan(0);
      expect(sentSetting(spy.sent, colorOf)[0]).toMatch(/^BT\./);
    }

    const fixed = spyWorkers();
    const second = await SubtitleEngine.create({
      video,
      container,
      createWorker: fixed.create,
      backend: 'canvas2d',
      colorMatrix: null,
    });
    engines.push(second);
    await new Promise((r) => setTimeout(r, 200));
    expect(sentSetting(fixed.sent, colorOf)).toEqual([]);
  });
});

describe.runIf(supported)('presentVideoFrame', () => {
  it('reports the frame time, size and colors', () => {
    const container = makeContainer(320, 180);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    const host = VideoHost.create({ video });
    hosts.push(host);
    const times: number[] = [];
    host.onFrame((ms) => times.push(ms));
    const storage: number[] = [];
    host.on('storage', (s) => storage.push(s.storageWidth, s.storageHeight));
    host.presentVideoFrame({
      timestamp: 1_005_000,
      displayWidth: 640,
      displayHeight: 360,
      colorSpace: { matrix: 'bt709', primaries: 'bt709', transfer: 'bt709', fullRange: true },
    });
    expect(times).toEqual([1005]);
    expect(storage).toEqual([640, 360]);
    expect(host.state.colorMatrix).toBe('BT.709 PC');
    host.presentVideoFrame({ timestamp: 1_046_000, displayWidth: 640, displayHeight: 360 });
    expect(times).toEqual([1005, 1046]);
    expect(storage).toHaveLength(2);
  });

  it('leaves a real VideoFrame open', () => {
    if (typeof VideoFrame !== 'function') return;
    const container = makeContainer(320, 180);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    const host = VideoHost.create({ video });
    hosts.push(host);
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 36;
    canvas.getContext('2d')?.fillRect(0, 0, 64, 36);
    const frame = new VideoFrame(canvas, { timestamp: 2_500_000 });
    const times: number[] = [];
    host.onFrame((ms) => times.push(ms));
    host.presentVideoFrame(frame);
    expect(times).toEqual([2500]);
    expect(host.state.storageWidth).toBe(64);
    // a closed frame has no format
    expect(frame.format).not.toBeNull();
    frame.close();
  });
});
