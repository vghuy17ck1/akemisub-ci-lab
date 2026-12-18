// bottomInset: unpositioned lines keep clear of a control bar, positioned ones stay on the picture.
import { SubtitleEngine } from '@akemisub/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { server } from 'vitest/browser';
import { readCanvas } from '../src/browser-engine.ts';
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
  if (server.browser === 'webkit' && !(await canLoadTestVideo())) context.skip();
});

afterEach(cleanup);

const SIZE = { width: 320, height: 180 };
const INSET = 30;

// A line at the bottom, a bottom aligned line placed with \pos, and a line at the top
const SCRIPT = `${HEADER(SIZE.width, SIZE.height)}Dialogue: 0,0:00:00.50,0:00:01.00,Default,,0,0,0,,Bottom line
Dialogue: 0,0:00:01.50,0:00:02.00,Default,,0,0,0,,{\\an2\\pos(160,170)}Placed line
Dialogue: 0,0:00:02.50,0:00:03.00,Default,,0,0,0,,{\\an8}Top line
`;
const VTT = `WEBVTT

00:01.000 --> 00:02.000
Automatic line

00:03.000 --> 00:04.000 line:20%
Placed cue
`;

async function setup(extra: { bottomInset?: number } = {}) {
  const container = makeContainer(SIZE.width, SIZE.height);
  const video = makeVideo(container, 'inset:0;width:100%;height:100%');
  await loadSource(video);
  const engine = await SubtitleEngine.create({
    video,
    container,
    createWorker: tracker.create,
    backend: 'canvas2d',
    defaultFamily: 'Lato',
    ...extra,
  });
  engines.push(engine);
  await engine.setFonts({ fonts: [{ name: 'Lato', data: await lato() }] });
  return { container, video, engine };
}

// The rows the drawn pixels cover, read once the engine has drawn every frame it was asked for
async function rowsAt(engine: SubtitleEngine, video: HTMLVideoElement, seconds: number) {
  await seekTo(video, seconds);
  await settle(engine);
  const canvas = video.parentElement?.querySelector('canvas') as HTMLCanvasElement;
  const { width, height, rgba } = readCanvas(canvas);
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
  expect(top).toBeGreaterThanOrEqual(0);
  return { top, bottom };
}

describe('ASS with a bottom inset', () => {
  it('moves a bottom line up and leaves placed and top lines alone', async () => {
    const plain = await setup();
    await plain.engine.select(await plain.engine.load({ text: SCRIPT }));
    const before = {
      bottom: await rowsAt(plain.engine, plain.video, 0.75),
      placed: await rowsAt(plain.engine, plain.video, 1.75),
      top: await rowsAt(plain.engine, plain.video, 2.75),
    };
    await cleanup();

    const { engine, video } = await setup({ bottomInset: INSET });
    await engine.select(await engine.load({ text: SCRIPT }));
    const bottom = await rowsAt(engine, video, 0.75);
    expect(before.bottom.bottom - bottom.bottom).toBeGreaterThanOrEqual(INSET - 1);
    expect(before.bottom.bottom - bottom.bottom).toBeLessThanOrEqual(INSET + 1);
    expect(await rowsAt(engine, video, 1.75)).toEqual(before.placed);
    expect(await rowsAt(engine, video, 2.75)).toEqual(before.top);
  });

  it('follows a runtime change, and 0 puts the line back', async () => {
    const { engine, video } = await setup();
    await engine.select(await engine.load({ text: SCRIPT }));
    const before = await rowsAt(engine, video, 0.75);
    await engine.setOptions({ bottomInset: INSET });
    await settle(engine);
    const moved = await rowsAt(engine, video, 0.75);
    expect(before.bottom - moved.bottom).toBeGreaterThanOrEqual(INSET - 1);
    await engine.setOptions({ bottomInset: 0 });
    await settle(engine);
    expect(await rowsAt(engine, video, 0.75)).toEqual(before);
  });

  it('rejects a bad value', async () => {
    const { engine } = await setup();
    await expect(engine.setOptions({ bottomInset: -1 })).rejects.toMatchObject({
      code: 'invalid-argument',
    });
  });
});

describe('captions with a bottom inset', () => {
  const part = (container: HTMLElement, name: string) =>
    (container.querySelector('[data-akemisub-captions]') as HTMLElement).shadowRoot?.querySelector(
      `[data-part="${name}"]`,
    ) as HTMLElement;
  const bottomOfCue = (container: HTMLElement) => {
    const origin = container.getBoundingClientRect();
    const box = part(container, 'cue-display').getBoundingClientRect();
    return box.bottom - origin.top;
  };

  async function cueAt(container: HTMLElement, video: HTMLVideoElement, seconds: number) {
    await seekTo(video, seconds);
    await expect.poll(() => part(container, 'cue-display'), { timeout: 5000 }).not.toBeNull();
    // the cue of another time may still be on its way out
    await expect
      .poll(() => part(container, 'cue-display').textContent, { timeout: 5000 })
      .toContain(seconds < 2 ? 'Automatic' : 'Placed');
    return bottomOfCue(container);
  }

  it('moves a cue with line auto up, and not a cue with a line', async () => {
    const plain = await setup();
    await plain.engine.select(await plain.engine.load({ text: VTT, type: 'vtt' }));
    const auto = await cueAt(plain.container, plain.video, 1.5);
    const placed = await cueAt(plain.container, plain.video, 3.5);
    await cleanup();

    const { container, video, engine } = await setup({ bottomInset: INSET });
    await engine.select(await engine.load({ text: VTT, type: 'vtt' }));
    expect(auto - (await cueAt(container, video, 1.5))).toBeCloseTo(INSET, 0);
    expect(await cueAt(container, video, 3.5)).toBeCloseTo(placed, 0);
  });

  it('follows a runtime change', async () => {
    const { container, video, engine } = await setup();
    await engine.select(await engine.load({ text: VTT, type: 'vtt' }));
    const before = await cueAt(container, video, 1.5);
    await engine.setOptions({ bottomInset: INSET });
    await expect
      .poll(() => before - bottomOfCue(container), { timeout: 5000 })
      .toBeCloseTo(INSET, 0);
  });
});
