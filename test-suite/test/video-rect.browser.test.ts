// The displayed video rectangle (M15): the math is checked against what the browser draws, by
// looking for the picture in a screenshot, and the engine canvas is checked against the rectangle.
import { createVideoRect, measureVideoRect, SubtitleEngine, type VideoRect } from '@akemisub/core';
import { afterEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { WorkerTracker } from '../src/browser-engine.ts';

const supported = 'transferControlToOffscreen' in HTMLCanvasElement.prototype;
const VIDEO_URL = new URL('../fixtures/video/playback-320x180.webm', import.meta.url).href;
const BOX_WIDTH = 400;
const BOX_HEIGHT = 300;
// the container shows this where there is no picture
const BACKDROP = [255, 0, 255];

const SHAPE = `[Script Info]
ScriptType: v4.00+
PlayResX: 320
PlayResY: 180

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Lato,20,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,0:01:00.00,Default,,0,0,0,,{\\p1}m 0 0 l 40 0 40 40 0 40`;

const tracker = new WorkerTracker();
const elements: HTMLElement[] = [];
const engines: SubtitleEngine[] = [];

afterEach(() => {
  for (const e of engines.splice(0)) e.destroy();
  for (const w of tracker.all.splice(0)) w.terminate();
  for (const el of elements.splice(0)) el.remove();
});

async function setup(videoStyle: string, width = BOX_WIDTH, height = BOX_HEIGHT) {
  const container = document.createElement('div');
  container.style.cssText = `position:relative;overflow:hidden;width:${width}px;height:${height}px;background:rgb(${BACKDROP})`;
  document.body.append(container);
  elements.push(container);
  const video = document.createElement('video');
  video.muted = true;
  video.style.cssText = `position:absolute;${videoStyle}`;
  container.append(video);
  video.src = VIDEO_URL;
  await new Promise<void>((resolve, reject) => {
    video.addEventListener('loadeddata', () => resolve(), { once: true });
    video.addEventListener('error', () => reject(new Error('the test video did not load')), {
      once: true,
    });
  });
  // let the first frame reach the screen
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return { container, video };
}

// The box around the pixels that are not the backdrop, in the screenshot of the container
async function pictureBox(container: HTMLElement) {
  // with `base64` and no `save` the result is the base64 text of the PNG
  const shot = await page.screenshot({ element: container, base64: true, save: false });
  const bytes = Uint8Array.from(atob(shot), (c) => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  console.log('PROBE screenshot png bytes=' + bytes.length + ' bitmap=' + bitmap.width + 'x' + bitmap.height + ' dpr=' + devicePixelRatio);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.drawImage(bitmap, 0, 0);
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x);
      const away =
        Math.abs((data[i] as number) - (BACKDROP[0] as number)) +
        Math.abs((data[i + 1] as number) - (BACKDROP[1] as number)) +
        Math.abs((data[i + 2] as number) - (BACKDROP[2] as number));
      if (away > 24) {
        left = Math.min(left, x);
        right = Math.max(right, x + 1);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y + 1);
      }
    }
  }
  return { left, top, right, bottom, width, height };
}

// what the screenshot can show of the rectangle: the part inside the container
function visible(rect: VideoRect, width: number, height: number) {
  return {
    left: Math.max(0, rect.x),
    top: Math.max(0, rect.y),
    right: Math.min(width, rect.x + rect.width),
    bottom: Math.min(height, rect.y + rect.height),
  };
}

const CASES: [name: string, style: string, width?: number, height?: number][] = [
  ['contain, a wide box', 'left:0;top:0;width:400px;height:300px;object-fit:contain'],
  ['contain, a tall box', 'left:0;top:0;width:200px;height:300px;object-fit:contain', 200, 300],
  ['default object-fit', 'left:0;top:0;width:400px;height:300px'],
  ['cover', 'left:0;top:0;width:400px;height:300px;object-fit:cover'],
  ['fill', 'left:0;top:0;width:400px;height:300px;object-fit:fill'],
  ['none', 'left:0;top:0;width:400px;height:300px;object-fit:none'],
  ['scale-down in a big box', 'left:0;top:0;width:400px;height:300px;object-fit:scale-down'],
  ['scale-down in a small box', 'left:0;top:0;width:200px;height:90px;object-fit:scale-down'],
  ['object-position 0 0', 'left:0;top:0;width:400px;height:300px;object-position:0 0'],
  [
    'object-position right bottom',
    'left:0;top:0;width:400px;height:300px;object-position:100% 100%',
  ],
  ['object-position in px', 'left:0;top:0;width:400px;height:300px;object-position:12px 34px'],
  ['video not at the corner', 'left:30px;top:20px;width:300px;height:200px'],
  [
    'padding and border',
    'left:10px;top:10px;width:380px;height:280px;box-sizing:border-box;padding:20px 10px;border:6px solid rgb(255,0,255)',
  ],
  ['odd aspect ratio', 'left:0;top:0;width:333px;height:211px;object-fit:contain'],
];

// Browsers without OffscreenCanvas (Playwright's WebKit) do not load the WebM fixture in time
describe.runIf(supported)('the displayed video rectangle', () => {
  it.each(CASES)(
    'matches the picture on screen: %s',
    { timeout: 30_000 },
    async (_name, style, width = BOX_WIDTH, height = BOX_HEIGHT) => {
      const { container, video } = await setup(style, width, height);
      expect(video.videoWidth).toBe(320);
      const rect = measureVideoRect(createVideoRect(), video, container);
      const want = visible(rect, width, height);
      const got = await pictureBox(container);
      // an edge on a fraction of a pixel is drawn on one of the two pixels around it
      for (const edge of ['left', 'top', 'right', 'bottom'] as const) {
        expect(Math.abs(got[edge] - want[edge]), edge).toBeLessThanOrEqual(1);
      }
    },
  );

  it('is the whole container for a video that is not in the page', () => {
    const container = document.createElement('div');
    container.style.cssText = 'position:relative;width:200px;height:100px';
    document.body.append(container);
    elements.push(container);
    const rect = measureVideoRect(createVideoRect(), document.createElement('video'), container);
    expect(rect).toEqual({ x: 0, y: 0, width: 200, height: 100 });
  });
});

// The size the canvas is drawn from. A canvas handed to a worker keeps its width attribute in
// Chromium, but a bitmap of it has the size the worker set.
async function backing(canvas: HTMLCanvasElement): Promise<[number, number]> {
  const bitmap = await createImageBitmap(canvas);
  const size: [number, number] = [bitmap.width, bitmap.height];
  bitmap.close();
  return size;
}

async function engineOn(videoStyle: string, extra: { maxRenderHeight?: number } = {}) {
  const { container, video } = await setup(videoStyle);
  const engine = await SubtitleEngine.create({
    video,
    container,
    createWorker: tracker.create,
    backend: 'canvas2d',
    defaultFamily: 'Lato',
    ...extra,
  });
  engines.push(engine);
  const lato = await (
    await fetch(new URL('../fonts/files/Lato-Regular.ttf', import.meta.url))
  ).arrayBuffer();
  await engine.setFonts({ fonts: [{ name: 'Lato', data: lato }] });
  // the canvas takes its backing size from the worker once a frame is drawn
  await engine.select(await engine.load({ text: SHAPE }));
  const canvas = container.querySelector('canvas') as HTMLCanvasElement;
  return { engine, container, video, canvas };
}

describe.runIf(supported)('the engine canvas', () => {
  it('covers the displayed video, not the whole container', { timeout: 30_000 }, async () => {
    const { container, video, canvas } = await engineOn(
      'left:0;top:0;width:400px;height:300px;object-fit:contain',
    );
    const rect = measureVideoRect(createVideoRect(), video, container);
    expect(rect.height).toBeLessThan(BOX_HEIGHT);
    expect(canvas.style.left).toBe(`${rect.x}px`);
    expect(canvas.style.top).toBe(`${rect.y}px`);
    expect(canvas.style.width).toBe(`${rect.width}px`);
    expect(canvas.style.height).toBe(`${rect.height}px`);
    const ratio = window.devicePixelRatio || 1;
    await expect
      .poll(() => backing(canvas), { timeout: 10_000 })
      .toEqual([Math.round(rect.width * ratio), Math.round(rect.height * ratio)]);
  });

  it('follows a change of the container', { timeout: 30_000 }, async () => {
    const { container, canvas, video } = await engineOn(
      'left:0;top:0;width:100%;height:100%;object-fit:contain',
    );
    container.style.width = '200px';
    container.style.height = '300px';
    await expect.poll(() => canvas.style.width).toBe('200px');
    const rect = measureVideoRect(createVideoRect(), video, container);
    expect(rect.width).toBe(200);
    expect(Number.parseFloat(canvas.style.top)).toBeCloseTo(rect.y);
  });

  it('keeps the backing store under maxRenderHeight', { timeout: 30_000 }, async () => {
    const { canvas, video, container } = await engineOn(
      'left:0;top:0;width:400px;height:300px;object-fit:fill',
      { maxRenderHeight: 100 },
    );
    const rect = measureVideoRect(createVideoRect(), video, container);
    await expect
      .poll(() => backing(canvas), { timeout: 10_000 })
      .toEqual([Math.round((rect.width * 100) / rect.height), 100]);
    // CSS still covers the picture
    expect(canvas.style.height).toBe(`${rect.height}px`);
  });

  it('rejects a maxRenderHeight that is not a positive integer', async () => {
    const container = document.createElement('div');
    await expect(
      SubtitleEngine.create({
        video: document.createElement('video'),
        container,
        createWorker: tracker.create,
        maxRenderHeight: 0,
      }),
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });
});
