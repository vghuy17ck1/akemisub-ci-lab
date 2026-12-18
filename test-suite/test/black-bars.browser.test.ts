// useBlackBars: subtitles in the bars around the picture. A 16:9 video with object-fit contain in a
// 4:3 box of 400x300 CSS px: the picture is 400x225, with a 37.5 px bar above and below.
import { SubtitleEngine } from '@akemisub/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { server } from 'vitest/browser';
import { afterFrames, readCanvas } from '../src/browser-engine.ts';
import {
  canLoadTestVideo,
  cleanup,
  engines,
  HEADER,
  lato,
  loadSource,
  makeContainer,
  makeVideo,
  seekTo,
  settle,
  tracker,
} from '../src/video-fixture.ts';

beforeEach(async (context) => {
  console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=22');
  if (server.browser === 'webkit' && !(await canLoadTestVideo())) context.skip();
});

afterEach(cleanup);

const BOX = { width: 400, height: 300 };
const PICTURE = { top: 37.5, bottom: 262.5, height: 225 };

// One line at the bottom, and one placed near the top of the picture
const SCRIPT = `${HEADER(320, 180)}Dialogue: 0,0:00:00.50,0:00:01.00,Default,,0,0,0,,Bottom line
Dialogue: 0,0:00:01.50,0:00:02.00,Default,,0,0,0,,{\\an8\\pos(160,10)}Placed line
`;
const VTT = 'WEBVTT\n\n00:01.000 --> 00:02.000\nHello there\n';

async function setup(extra: { useBlackBars?: boolean } = {}) {
  const container = makeContainer(BOX.width, BOX.height);
  const video = makeVideo(container, 'inset:0;width:100%;height:100%;object-fit:contain');
  console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=39');
  await loadSource(video);
  console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=40');
  const engine = await SubtitleEngine.create({
    video,
    container,
    createWorker: tracker.create,
    backend: 'canvas2d',
    defaultFamily: 'Lato',
    ...extra,
  });
  engines.push(engine);
  console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=49');
  await engine.setFonts({ fonts: [{ name: 'Lato', data: await lato() }] });
  return { container, video, engine };
}

const canvasIn = (container: HTMLElement) => container.querySelector('canvas') as HTMLCanvasElement;

function cssBox(element: Element, container: HTMLElement) {
  const box = element.getBoundingClientRect();
  const origin = container.getBoundingClientRect();
  return {
    left: box.left - origin.left,
    top: box.top - origin.top,
    width: box.width,
    height: box.height,
  };
}

// The rows the drawn pixels cover, in CSS px of the canvas box (the whole container by default)
function litRows(
  canvas: HTMLCanvasElement,
  cssHeight = BOX.height,
): { top: number; bottom: number } | null {
  const { width, height, rgba } = readCanvas(canvas);
  const scale = cssHeight / height;
  let top = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if ((rgba[(y * width + x) * 4 + 3] as number) > 0) {
        if (top < 0) top = y;
        bottom = y + 1;
        break;
      }
    }
  }
  return top < 0 ? null : { top: top * scale, bottom: bottom * scale };
}

// The rows the drawn pixels cover, read once the engine has drawn every frame it was asked for. A
// canvas that a worker is still drawing to can stall a read for seconds in Firefox, so there is no
// polling of pixels.
async function rowsNow(engine: SubtitleEngine, container: HTMLElement, cssHeight = BOX.height) {
  console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=91');
  await settle(engine);
  return litRows(canvasIn(container), cssHeight);
}

async function rowsAt(
  engine: SubtitleEngine,
  video: HTMLVideoElement,
  container: HTMLElement,
  seconds: number,
  cssHeight = BOX.height,
) {
  console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=102');
  await seekTo(video, seconds);
  console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=103');
  let rows = await rowsNow(engine, container, cssHeight);
  // WebKit can show the canvas a few frames after the worker drew it
  for (let i = 0; i < 10 && rows === null; i++) {
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=106');
    await afterFrames(3);
    rows = litRows(canvasIn(container), cssHeight);
  }
  expect(rows).not.toBeNull();
  return rows as { top: number; bottom: number };
}

describe('ASS in the black bars', () => {
  it('off: the canvas is the picture', async () => {
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=115');
    const { container, video, engine } = await setup();
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=116');
    await engine.select(await engine.load({ text: SCRIPT }));
    const box = cssBox(canvasIn(container), container);
    expect(box.left).toBeCloseTo(0, 0);
    expect(box.top).toBeCloseTo(PICTURE.top, 0);
    expect(box.width).toBeCloseTo(BOX.width, 0);
    expect(box.height).toBeCloseTo(PICTURE.height, 0);
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=122');
    const rows = await rowsAt(engine, video, container, 0.75, PICTURE.height);
    expect(rows.bottom).toBeLessThanOrEqual(PICTURE.height + 1);
  });

  it('on: the canvas is the box, the bottom line is in the bar, a \\pos line stays on the picture', async () => {
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=127');
    const { container, video, engine } = await setup({ useBlackBars: true });
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=128');
    await engine.select(await engine.load({ text: SCRIPT }));
    const box = cssBox(canvasIn(container), container);
    expect(box).toMatchObject({ left: 0, top: 0, width: BOX.width, height: BOX.height });
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=131');
    const bottom = await rowsAt(engine, video, container, 0.75);
    expect(bottom.bottom).toBeGreaterThan(PICTURE.bottom);
    expect(bottom.bottom).toBeLessThanOrEqual(BOX.height);
    // the placed line: y = 10 of 180 maps to 37.5 + 10 * 225 / 180 on the picture
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=135');
    const placed = await rowsAt(engine, video, container, 1.75);
    expect(placed.top).toBeGreaterThanOrEqual(PICTURE.top);
    expect(placed.bottom).toBeLessThan(PICTURE.bottom);
    expect(placed.top).toBeLessThan(PICTURE.top + 40);
  });

  it('follows a runtime toggle in both directions', async () => {
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=142');
    const { container, video, engine } = await setup();
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=143');
    await engine.select(await engine.load({ text: SCRIPT }));
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=144');
    const before = await rowsAt(engine, video, container, 0.75, PICTURE.height);
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=145');
    await engine.setOptions({ useBlackBars: true });
    expect(cssBox(canvasIn(container), container).height).toBeCloseTo(BOX.height, 0);
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=147');
    const on = await rowsNow(engine, container);
    expect(on?.bottom).toBeGreaterThan(PICTURE.bottom);
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=149');
    await engine.setOptions({ useBlackBars: false });
    expect(cssBox(canvasIn(container), container).height).toBeCloseTo(PICTURE.height, 0);
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=151');
    const off = await rowsNow(engine, container, PICTURE.height);
    expect(off?.bottom).toBeCloseTo(before.bottom, 0);
  });

  it('adds the bars to the margins of the app', async () => {
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=156');
    const { container, video, engine } = await setup({ useBlackBars: true });
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=157');
    await engine.select(await engine.load({ text: SCRIPT }));
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=158');
    const plain = await rowsAt(engine, video, container, 1.75);
    // a margin of the app moves a placed line down, as it does in libass
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=160');
    await engine.setOptions({ margins: { top: 60, bottom: 0, left: 0, right: 0 } });
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=161');
    const moved = await rowsNow(engine, container);
    expect(moved?.top).toBeGreaterThan(plain.top + 30);
  });
});

describe('captions in the black bars', () => {
  const captionsIn = (container: HTMLElement) =>
    container.querySelector('[data-akemisub-captions]') as HTMLElement;
  const part = (container: HTMLElement, name: string) =>
    captionsIn(container).shadowRoot?.querySelector(`[data-part="${name}"]`) as HTMLElement;

  async function shown(useBlackBars: boolean) {
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=173');
    const { container, video, engine } = await setup({ useBlackBars });
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=174');
    await engine.select(await engine.load({ text: VTT, type: 'vtt' }));
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=175');
    await seekTo(video, 1.5);
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=176');
    await expect.poll(() => part(container, 'cue-display'), { timeout: 5000 }).not.toBeNull();
    return { container, video, engine };
  }

  it('off: the cues sit in the picture', async () => {
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=181');
    const { container } = await shown(false);
    const area = cssBox(captionsIn(container), container);
    expect(area.top).toBeCloseTo(PICTURE.top, 0);
    expect(area.height).toBeCloseTo(PICTURE.height, 0);
    const cue = cssBox(part(container, 'cue-display'), container);
    expect(cue.top + cue.height).toBeLessThanOrEqual(PICTURE.bottom + 1);
  });

  it('on: the cues sit at the bottom of the box, with the same text size', async () => {
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=190');
    const off = await shown(false);
    const offSize = getComputedStyle(part(off.container, 'cue')).fontSize;
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=192');
    await cleanup();
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=193');
    const { container } = await shown(true);
    const area = cssBox(captionsIn(container), container);
    expect(area).toMatchObject({ left: 0, top: 0, width: BOX.width, height: BOX.height });
    const cue = cssBox(part(container, 'cue-display'), container);
    expect(cue.top + cue.height).toBeGreaterThan(PICTURE.bottom);
    expect(cue.top + cue.height).toBeLessThanOrEqual(BOX.height);
    expect(getComputedStyle(part(container, 'cue')).fontSize).toBe(offSize);
  });

  it('follows a runtime toggle', async () => {
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=203');
    const { container, engine } = await shown(false);
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=204');
    await engine.setOptions({ useBlackBars: true });
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=205');
    await expect
      .poll(() => cssBox(captionsIn(container), container).height, { timeout: 5000 })
      .toBeCloseTo(BOX.height, 0);
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=208');
    await engine.setOptions({ useBlackBars: false });
    console.log('PROBE black-bars t=' + Math.round(performance.now()) + ' line=209');
    await expect
      .poll(() => cssBox(captionsIn(container), container).height, { timeout: 5000 })
      .toBeCloseTo(PICTURE.height, 0);
  });
});
