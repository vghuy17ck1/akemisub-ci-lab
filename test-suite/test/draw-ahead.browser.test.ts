// A playing 23.976 fps video: the driver guesses each next frame time from the frame callbacks,
// and the picture the engine stops on is the one for the paused time.
import { FontManager, FrameDriver, NO_NEXT_MS, SubtitleEngine } from '@akemisub/core';
import { afterEach, describe, expect, it } from 'vitest';
import {
  gradeFrames,
  primeCanvases,
  ReferenceRenderer,
  readCanvas,
  WorkerTracker,
} from '../src/browser-engine.ts';

const supported = 'transferControlToOffscreen' in HTMLCanvasElement.prototype;
const VIDEO_URL = new URL('../fixtures/video/playback-23976-320x180.webm', import.meta.url).href;
const LATO_URL = new URL('../fonts/files/Lato-Regular.ttf', import.meta.url).href;
const WIDTH = 320;
const HEIGHT = 180;
const WINDOW_FRAMES = 48;
// the frame times of the fixture, which a muxer stores rounded to whole ms
const FRAME_TIMES_MS = new Set(Array.from({ length: 100 }, (_, k) => Math.round((k * 1001) / 24)));

// a new line every 300 ms, so a plan shown at the wrong time is a different picture
const SCRIPT = `[Script Info]
ScriptType: v4.00+
PlayResX: ${WIDTH}
PlayResY: ${HEIGHT}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Lato,32,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,2,0,0,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${Array.from({ length: 13 }, (_, i) => {
  const s = (t: number) =>
    `0:00:0${Math.floor(t / 1000)}.${String((t % 1000) / 10).padStart(2, '0')}`;
  return `Dialogue: 0,${s(i * 300)},${s(i * 300 + 300)},Default,,0,0,0,,Line ${i}`;
}).join('\n')}
`;

const tracker = new WorkerTracker();
const engines: SubtitleEngine[] = [];
const elements: HTMLElement[] = [];

afterEach(() => {
  for (const e of engines.splice(0)) e.destroy();
  for (const w of tracker.all.splice(0)) w.terminate();
  for (const el of elements.splice(0)) el.remove();
});

describe.runIf(!supported)('without transferControlToOffscreen', () => {
  it('has nothing to check here', () => {
    expect(supported).toBe(false);
  });
});

describe.runIf(supported)('drawing ahead on a 23.976 fps video', () => {
  it('guesses the next frame time and shows the right picture when it stops', async () => {
    const container = document.createElement('div');
    container.style.cssText = `position:relative;width:${WIDTH}px;height:${HEIGHT}px`;
    document.body.append(container);
    elements.push(container);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    container.append(video);
    video.src = VIDEO_URL;
    await new Promise<void>((resolve, reject) => {
      video.addEventListener('loadeddata', () => resolve(), { once: true });
      video.addEventListener('error', () => reject(new Error('the test video did not load')), {
        once: true,
      });
    });

    const lato = new Uint8Array(await (await fetch(LATO_URL)).arrayBuffer());
    const engine = await SubtitleEngine.create({
      video,
      container,
      createWorker: tracker.create,
      backend: 'canvas2d',
      defaultFamily: 'Lato',
    });
    engines.push(engine);
    await engine.setFonts({ fonts: [{ name: 'Lato', data: lato.slice() }] });
    let lastRenderMs = -1;
    engine.on('render', (e) => {
      lastRenderMs = e.timeMs;
    });
    await engine.select(await engine.load({ text: SCRIPT }));

    // a second driver on the same video sees the same frame callbacks as the engine's
    const reports: [number, number][] = [];
    const driver = new FrameDriver(video);
    driver.onFrame((ms, next) => reports.push([ms, next]));

    const fonts = await FontManager.create({ defaultFamily: 'Lato' });
    await fonts.addFonts([{ name: 'Lato', data: lato.slice() }]);
    const reference = new ReferenceRenderer({
      fonts,
      script: SCRIPT,
      width: WIDTH,
      height: HEIGHT,
      storageWidth: WIDTH,
      storageHeight: HEIGHT,
    });

    // one uninterrupted play, long enough for the predictor's window to fill
    video.currentTime = 0;
    await video.play();
    await expect
      .poll(() => video.ended || video.currentTime, { timeout: 8000 })
      .toBeGreaterThan(3.6);
    video.pause();
    const steady = reports.slice(WINDOW_FRAMES, -2);
    let right = 0;
    for (let i = 0; i + 1 < steady.length; i++) {
      const [ms, next] = steady[i] as [number, number];
      if (next === NO_NEXT_MS) continue;
      // a guess is a later frame time of the video, whatever the page load did to the callbacks
      expect(next, `guess after ${ms} ms`).toBeGreaterThan(ms);
      expect(FRAME_TIMES_MS.has(next), `guess ${next} ms is a frame time`).toBe(true);
      if (next === (steady[i + 1] as [number, number])[0]) right++;
    }
    // the right share depends on the page load, so it is logged and only bounded below
    console.info(`draw-ahead: ${right} of ${steady.length - 1} frames got the next time right`);
    expect(right).toBeGreaterThan(0);
    driver.destroy();

    for (const stopAt of [0.9, 1.7, 2.5]) {
      video.currentTime = 0.1;
      await video.play();
      await expect.poll(() => video.currentTime, { timeout: 5000 }).toBeGreaterThan(stopAt);
      video.pause();
      await expect
        .poll(() => lastRenderMs, { timeout: 5000 })
        .toBe(Math.floor(video.currentTime * 1000 + 1e-6));
      await new Promise((resolve) => setTimeout(resolve, 150));
      await primeCanvases();
      const graded = gradeFrames(
        readCanvas(container.querySelector('canvas') as HTMLCanvasElement),
        await reference.frame(lastRenderMs),
      );
      expect(graded.litPixels, `lit pixels at ${lastRenderMs}`).toBeGreaterThan(100);
      expect(graded.grade, `at ${lastRenderMs} ms: ${graded.diffPixels} pixels differ`).toBe(
        'SAME',
      );
    }
  });
});
