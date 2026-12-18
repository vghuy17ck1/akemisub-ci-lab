// A WebGPU engine ends, and the next one starts on the parked worker: the worker makes a second
// device after destroying the first.
import { SubtitleEngine } from '@akemisub/core';
import { afterEach, describe, expect, it } from 'vitest';
import { readShown } from '../src/browser-engine.ts';
import { webgpuWorks } from '../src/gpu-features.ts';
import {
  cleanup,
  lato,
  loadSource,
  makeContainer,
  makeVideo,
  tracker,
} from '../src/video-fixture.ts';

const supported =
  'transferControlToOffscreen' in HTMLCanvasElement.prototype && (await webgpuWorks());

const SCRIPT = `[Script Info]
PlayResX: 320
PlayResY: 180

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Lato,36,&H00FFFFFF,&H00FFFFFF,&H000000FF,&H80000000,0,0,0,0,100,100,0,0,1,2,2,5,0,0,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,0:01:00.00,Default,,0,0,0,,Parked
`;

afterEach(cleanup);

async function lit(container: HTMLElement): Promise<number> {
  const canvas = [...container.querySelectorAll('canvas')].find(
    (c) => c.style.visibility !== 'hidden',
  );
  if (!canvas) return 0;
  const { rgba } = await readShown(canvas);
  let n = 0;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 0) n++;
  return n;
}

async function engineWithCaption() {
  const container = makeContainer(320, 180);
  const video = makeVideo(container, 'inset:0;width:100%;height:100%');
  await loadSource(video);
  const engine = await SubtitleEngine.create({
    video,
    container,
    createWorker: tracker.create,
    backend: 'webgpu',
    defaultFamily: 'Lato',
  });
  await engine.setFonts({ fonts: [{ name: 'Lato', data: await lato() }] });
  await engine.select(await engine.load({ text: SCRIPT }));
  await expect.poll(() => lit(container), { timeout: 8000 }).toBeGreaterThan(100);
  expect(engine.stats().backend).toBe('webgpu');
  return engine;
}

describe.runIf(supported)('a WebGPU engine on a parked worker', () => {
  it('draws the same way as on a new worker', async () => {
    const created = tracker.created;
    const first = await engineWithCaption();
    await first.destroy();
    const second = await engineWithCaption();
    expect(tracker.created - created).toBe(1);
    await second.destroy();
  });
});
